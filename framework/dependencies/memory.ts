// Module imports
// Importing Context interface to type our dependency injection container context.
// WHY: We need access to the application logger for structured observability.
import { Context } from '@framework/interfaces/context';
// Importing IMemoryDatabase interface to ensure our implementation fulfills the contract.
// WHY: Relying on interfaces allows us to easily swap out implementations (e.g., for testing or different backends).
import { IMemoryDatabase } from '@framework/interfaces/memory';
// Importing createClient and RedisClientType from node-redis.
// WHY: node-redis is the industry standard, highly performant Redis client for Node.js.
import { createClient, RedisClientType } from 'redis';

/**
 * MemoryDatabase Class (Redis/DragonflyDB)
 *
 * A production-grade wrapper for Redis operations, providing a simplified API
 * for caching, locking, and temporary storage. Designed to work seamlessly with
 * DragonflyDB (Redis-compatible) at hyper-scale.
 *
 * WHY THIS EXISTS:
 * Raw Redis clients require significant boilerplate for robust connection management,
 * error handling, and serialization. This class abstracts away those concerns,
 * providing a resilient, context-aware interface tailored to our application's needs.
 */
export class MemoryDatabase implements IMemoryDatabase {
  // context holds our application dependencies like the logger.
  private readonly context: Context;
  // client holds the actual instance of the node-redis client.
  private readonly client: RedisClientType;

  /**
   * Initializes the Redis client with robust connection and retry strategies.
   *
   * @param context Application context.
   * @param url Redis connection URL (e.g. redis://localhost:6379).
   */
  constructor(context: Context, url: string) {
    this.context = context;

    // Initialize client with robust, battle-tested settings for production.
    // HOW: We configure sockets for keep-alive and a custom reconnect strategy
    // utilizing exponential backoff with jitter to prevent thundering herd problems.
    this.client = createClient({
      url,
      // Socket configuration for resilience in transient network environments (e.g., Kubernetes).
      socket: {
        connectTimeout: 10000, // 10s timeout for initial connection to avoid indefinite hangs.
        keepAlive: true, // Enable TCP Keep-alive
        keepAliveInitialDelay: 5000, // Sending packets every 5s to prevent ghost dead connections.
        reconnectStrategy: (retries: number) => {
          // If we've retried too many times, we could throw, but in highly available systems,
          // it's often better to keep trying with a max backoff.
          // Exponential backoff: min(2^retries * 50ms, 5000ms)
          const delay = Math.min(Math.pow(2, retries) * 50, 5000);
          // Add jitter (±20%) to prevent synchronized reconnections from multiple instances (thundering herd).
          const jitter = Math.random() * 0.4 + 0.8;
          return delay * jitter;
        },
      },
    });

    // Register event listeners immediately to monitor client state.
    this.registerEventListeners();
  }

  /**
   * Registers event listeners to monitor the Redis client lifecycle.
   *
   * HOW: Attaches listeners to standard node-redis events ('error', 'connect', 'ready', 'reconnecting', 'end').
   * WHY: Deep observability into the connection pool's state is critical for diagnosing
   * cache latency or availability issues in production.
   */
  private registerEventListeners(): void {
    this.client.on('error', (err) => {
      // Log as error, but note that the client will auto-reconnect based on the reconnectStrategy.
      this.context.logger.error({ err }, 'Redis Client Error');
    });

    this.client.on('connect', () => {
      this.context.logger.info('Redis connection established (socket connected)');
    });

    this.client.on('ready', () => {
      this.context.logger.info('Redis client ready to receive commands');

      // Start a manual heartbeat every 30s to prevent idle timeouts.
      // WHY: Some L7 proxies/load balancers close idle connections. A protocol-level PING
      // ensures the connection is seen as active.
      const heartbeatInterval = setInterval(async () => {
        if (this.client.isOpen) {
          try {
            await this.client.ping();
          } catch (error) {
            this.context.logger.error({ err: error }, 'Redis heartbeat failed');
          }
        } else {
          clearInterval(heartbeatInterval);
        }
      }, 30000);
    });

    this.client.on('reconnecting', () => {
      this.context.logger.warn('Redis client is attempting to reconnect');
    });

    this.client.on('end', () => {
      this.context.logger.warn('Redis client connection closed permanently');
    });
  }

  /**
   * Connects to the Redis server.
   *
   * HOW: Explicitly calls connect() on the client if it's not already open.
   * WHY: Explicit connection during application startup ensures we fail fast
   * if the cache layer is a hard dependency, preventing partial application states.
   */
  public async connect(): Promise<void> {
    if (!this.client.isOpen) {
      this.context.logger.info('Attempting to connect to Redis...');
      await this.client.connect();
    } else {
      this.context.logger.info('Redis client is already connected');
    }
  }

  /**
   * Disconnects from Redis gracefully.
   *
   * HOW: Uses client.quit() which waits for pending replies, rather than client.disconnect() which drops instantly.
   * WHY: Prevents data loss for in-flight cache writes during a graceful shutdown.
   */
  public async disconnect(): Promise<void> {
    if (this.client.isOpen) {
      this.context.logger.info('Closing Redis connection gracefully...');
      await this.client.quit();
      this.context.logger.info('Disconnected from Redis');
    }
  }

  /**
   * Performs a health check (PING).
   *
   * HOW: Sends a PING command to the server. If it returns 'PONG' or just succeeds, we're healthy.
   * WHY: Essential for orchestration (Kubernetes) to verify the cache is actually responsive,
   * not just that the socket is open.
   */
  public async isHealthy(): Promise<boolean> {
    try {
      // PING is a very low-overhead command.
      await this.client.ping();
      return true;
    } catch (error) {
      this.context.logger.error({ err: error }, 'Redis health check failed');
      return false;
    }
  }

  /**
   * Returns the raw Redis client instance.
   *
   * WHY: While this class provides common abstractions, developers may occasionally
   * need advanced commands (e.g., Streams, Bloom filters, raw Lua scripts). Exposing
   * the underlying client safely enables these use cases without bloat.
   */
  public getConnection(): RedisClientType {
    return this.client;
  }

  /**
   * Creates or overwrites a Hash set.
   *
   * HOW: Uses HSET to store the object and EXPIRE to set a TTL if provided.
   * WHY: Hash sets are memory-efficient in Redis for storing objects compared to JSON strings.
   *
   * @param key The key identifier.
   * @param data The object to store.
   * @param expirationInSeconds Optional TTL.
   */
  public async createHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void> {
    try {
      // Using MULTI (pipeline) could make this atomic, but for simple creation/update,
      // sequential execution is usually fine. Node-redis pipelines commands internally in many cases.
      await this.client.hSet(key, data);

      if (expirationInSeconds) {
        await this.client.expire(key, expirationInSeconds);
      }

      this.context.logger.debug({ key, expirationInSeconds }, 'HashSet created successfully');
    } catch (error) {
      const err = error as Error;
      this.context.logger.debug({ err, key }, `${this.constructor.name} internal error stack`);
      this.context.logger.error({ message: err.message, key }, `Failed to execute ${this.constructor.name} operation`);
      throw error;
    }
  }

  /**
   * Updates specific fields in an existing Hash set.
   *
   * HOW: Uses HSET which naturally upserts fields in an existing hash.
   * WHY: Avoids fetching the entire object just to update a single field, saving bandwidth.
   *
   * @param key The key identifier.
   * @param data The fields to update.
   * @param expirationInSeconds Optional TTL update.
   */
  public async updateHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void> {
    try {
      await this.client.hSet(key, data);

      if (expirationInSeconds) {
        await this.client.expire(key, expirationInSeconds);
      }

      this.context.logger.debug({ key }, 'HashSet updated successfully');
    } catch (error) {
      this.context.logger.error({ err: error, key }, 'Failed to update HashSet');
      throw error;
    }
  }

  /**
   * Retrieves the entire Hash object.
   *
   * HOW: Uses HGETALL to fetch all fields and values.
   * WHY: Provides a complete reconstruction of the stored object.
   *
   * @param key The key identifier.
   * @returns The object or null if not found.
   */
  public async getHashSet(key: string): Promise<Record<string, string> | null> {
    try {
      const data = await this.client.hGetAll(key);

      // hGetAll returns an empty object {} if the key does not exist.
      if (Object.keys(data).length === 0) {
        return null;
      }

      this.context.logger.debug({ key }, 'HashSet retrieved successfully');
      return data;
    } catch (error) {
      this.context.logger.error({ err: error, key }, 'Failed to retrieve HashSet');
      throw error;
    }
  }

  /**
   * Deletes a key.
   *
   * HOW: Uses DEL command.
   * WHY: Essential for cache invalidation.
   *
   * @param key The key to delete.
   */
  public async deleteHashSet(key: string): Promise<void> {
    try {
      await this.client.del(key);
      this.context.logger.debug({ key }, 'HashSet deleted successfully');
    } catch (error) {
      this.context.logger.error({ err: error, key }, 'Failed to delete HashSet');
      throw error;
    }
  }

  /**
   * Sets an expiration time on a key.
   *
   * HOW: Uses EXPIRE command.
   * WHY: Prevents stale data from accumulating infinitely, managing memory limits.
   *
   * @param key The key identifier.
   * @param expirationInSeconds TTL in seconds.
   */
  public async setExpiration(key: string, expirationInSeconds: number): Promise<void> {
    try {
      await this.client.expire(key, expirationInSeconds);
      this.context.logger.debug({ key, expirationInSeconds }, 'Expiration set successfully');
    } catch (error) {
      this.context.logger.error({ err: error, key }, 'Failed to set expiration');
      throw error;
    }
  }

  /**
   * Checks if a key exists.
   *
   * HOW: Uses EXISTS command.
   * WHY: Useful for quick existence checks without pulling data over the network.
   *
   * @param key The key identifier.
   * @returns boolean
   */
  public async exists(key: string): Promise<boolean> {
    try {
      const result = await this.client.exists(key);
      return result === 1;
    } catch (error) {
      this.context.logger.error({ err: error, key }, 'Failed to check existence');
      throw error;
    }
  }

  /**
   * Efficiently checks if a specific field in a Hash has a specific value.
   *
   * HOW: Uses HGET to fetch just the target property and compares it in memory.
   * WHY: Extremely fast status checking (e.g., checking if a transaction is 'pending')
   * without deserializing the entire hash object.
   *
   * @param key The hash key.
   * @param property The field name.
   * @param value The value to compare against.
   */
  public async hashSetHasProperty(key: string, property: string, value: string): Promise<boolean> {
    try {
      const propertyValue = await this.client.hGet(key, property);
      return propertyValue === value;
    } catch (error) {
      this.context.logger.error({ err: error, key, property }, 'Failed to check hash property');
      throw error;
    }
  }

  /**
   * Atomic operation to create a hash set only if the status property is not 'processed'.
   *
   * HOW: Uses a Lua script to evaluate existence and conditionally set fields atomically.
   * WHY: Critical for Idempotency in distributed systems. Prevents race conditions where
   * two consumers might process the same Kafka event simultaneously. Lua guarantees
   * the check-and-set happens as a single, uninterrupted transaction.
   *
   * @param key The key identifier.
   * @param data The object to store.
   * @param expirationInSeconds TTL in seconds.
   * @returns True if the set was created/updated, False if it was already 'processed'.
   */
  public async createHashSetIfNotProcessed(key: string, data: Record<string, string>, expirationInSeconds: number): Promise<boolean> {
    /**
     * Lua script for Redis:
     * 1. Check current 'status' field.
     * 2. If it equals 'processed', return 0 (false) immediately.
     * 3. Otherwise, set the fields and the expiration.
     * 4. Return 1 (true).
     */
    const luaScript = `
      local currentStatus = redis.call('HGET', KEYS[1], 'status')
      if currentStatus == 'processed' or currentStatus == 'processing' then
        return 0
      end
      redis.call('HSET', KEYS[1], unpack(ARGV, 2))
      redis.call('EXPIRE', KEYS[1], ARGV[1])
      return 1
    `;

    try {
      // Flatten the data object into a single array of strings for Redis ARGV unpacking.
      // E.g., { field1: 'val1', field2: 'val2' } -> ['field1', 'val1', 'field2', 'val2']
      const flattenedData: string[] = [];
      for (const [field, val] of Object.entries(data)) {
        flattenedData.push(field, val);
      }

      // Execute the Lua script on the Redis server.
      const result = await this.client.eval(luaScript, {
        keys: [key],
        arguments: [expirationInSeconds.toString(), ...flattenedData],
      });

      return result === 1;
    } catch (error) {
      this.context.logger.error({ err: error, key }, 'Failed atomic createHashSetIfNotProcessed');
      throw error;
    }
  }
}

/**
 * Factory function to create a MemoryDatabase instance.
 *
 * WHY: Encapsulates instantiation logic, facilitating dependency injection
 * and allowing us to mock the dependency during tests.
 *
 * @param context Application context.
 * @param url Redis connection URL.
 * @returns A new IMemoryDatabase instance.
 */
export const createMemoryDatabase = (context: Context, url: string): IMemoryDatabase => {
  return new MemoryDatabase(context, url);
};
