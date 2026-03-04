// Module imports
import { Context } from '@framework/interfaces/context'; // Context interface.
import { IMemoryDatabase } from '@framework/interfaces/memory'; // Interface for this wrapper.
import { createClient, RedisClientType } from 'redis'; // Node-redis client.

/**
 * MemoryDatabase Class (Redis/DragonflyDB)
 * Wrapper for Redis operations, providing a simplified API for caching, locking, and temporary storage.
 * Designed to work seamlessly with DragonflyDB (Redis-compatible).
 */
export class MemoryDatabase implements IMemoryDatabase {
  private readonly context: Context;
  private client: RedisClientType;

  /**
   * Initializes the Redis client.
   * @param context Application context.
   * @param url Redis connection URL (e.g. redis://localhost:6379).
   */
  constructor(context: Context, url: string) {
    this.context = context;

    // Initialize client with robust settings for production.
    this.client = createClient({
      url,
      // Socket configuration for resilience
      socket: {
        connectTimeout: 10000, // 10s timeout for initial connection
        keepAlive: true, // Enable TCP Keep-alive
        keepAliveInitialDelay: 5000, // Keep-alive packets every 5s to prevent ghost dead connections
        reconnectStrategy: (retries) => {
          // Exponential backoff with jitter
          const delay = Math.min(retries * 50, 2000);
          return delay;
        },
      },
    });

    this.client.on('error', (err) => this.context.logger.error(err, 'Redis Client Error'));
  }

  /**
   * Connects to the Redis server.
   */
  public async connect(): Promise<void> {
    if (!this.client.isOpen) {
      await this.client.connect();

      this.context.logger.info('Connected to Redis');
    }
  }

  /**
   * Disconnects from Redis.
   */
  public async disconnect(): Promise<void> {
    if (this.client.isOpen) {
      await this.client.quit();

      this.context.logger.info('Disconnected from Redis');
    }
  }

  /**
   * Health check ping.
   */
  public async isHealthy(): Promise<boolean> {
    try {
      await this.client.ping();

      return true;
    } catch (error) {
      this.context.logger.error(error, 'Redis health check failed');

      return false;
    }
  }

  /**
   * Returns the raw Redis client.
   * Useful for advanced operations not covered by this wrapper (e.g. Lua scripts).
   */
  public getConnection(): RedisClientType {
    return this.client;
  }

  /**
   * Creates or updates a Hash set with an optional expiration.
   * @param key The key of the hash.
   * @param data Object to store.
   * @param expirationInSeconds TTL in seconds.
   */
  public async createHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void> {
    await this.client.hSet(key, data);

    if (expirationInSeconds) {
      await this.client.expire(key, expirationInSeconds);
    }

    this.context.logger.debug(`HashSet ${key} created`); // Changed info to debug to reduce noise
  }

  /**
   * Updates fields in an existing Hash set.
   * @param key The key of the hash.
   * @param data Object fields to update.
   * @param expirationInSeconds Optional new TTL.
   */
  public async updateHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void> {
    await this.client.hSet(key, data);

    if (expirationInSeconds) {
      await this.client.expire(key, expirationInSeconds);
    }

    this.context.logger.debug(`HashSet ${key} updated`);
  }

  /**
   * Retrieves all fields from a Hash set.
   * @param key The key of the hash.
   * @returns The object or null if empty/not found.
   */
  public async getHashSet(key: string): Promise<Record<string, string> | null> {
    const data = await this.client.hGetAll(key);

    if (Object.keys(data).length === 0) {
      return null;
    }

    this.context.logger.debug(`HashSet ${key} retrieved`);

    return data;
  }

  /**
   * Deletes a key.
   * @param key The key to delete.
   */
  public async deleteHashSet(key: string): Promise<void> {
    await this.client.del(key);

    this.context.logger.debug(`HashSet ${key} deleted`);
  }

  /**
   * Checks if a key exists.
   */
  public async exists(key: string): Promise<boolean> {
    const result = await this.client.exists(key);

    return result === 1;
  }

  /**
   * Sets a TTL on a key.
   */
  public async setExpiration(key: string, expirationInSeconds: number): Promise<void> {
    await this.client.expire(key, expirationInSeconds);

    this.context.logger.debug(`Expiration for key ${key} set to ${expirationInSeconds} seconds`);
  }

  /**
   * Checks if a Hash field matches a specific value.
   * Useful for status checks without fetching the whole object.
   */
  public async hashSetHasProperty(key: string, property: string, value: string): Promise<boolean> {
    const propertyValue = await this.client.hGet(key, property);
    return propertyValue === value;
  }

  /**
   * Atomic operation to create a hash set only if the status property is not 'processed'.
   * Prevents race conditions where two consumers might try to process the same event.
   */
  public async createHashSetIfNotProcessed(key: string, data: Record<string, string>, expirationInSeconds: number): Promise<boolean> {
    /**
     * Lua script for Redis:
     * 1. Check current status.
     * 2. If already 'processed', return 0 (false).
     * 3. Otherwise, set the fields and the expiration.
     * 4. Return 1 (true).
     */
    const luaScript = `
      local currentStatus = redis.call('HGET', KEYS[1], 'status')
      if currentStatus == 'processed' then
        return 0
      end
      redis.call('HSET', KEYS[1], unpack(ARGV, 2))
      redis.call('EXPIRE', KEYS[1], ARGV[1])
      return 1
    `;

    // Flatten the data object into an array for Redis.
    const flattenedData: string[] = [];
    for (const [field, val] of Object.entries(data)) {
      flattenedData.push(field, val);
    }

    const result = await this.client.eval(luaScript, {
      keys: [key],
      arguments: [expirationInSeconds.toString(), ...flattenedData],
    });

    return result === 1;
  }
}

/**
 * Factory to create a MemoryDatabase instance.
 */
export const createMemoryDatabase = (context: Context, url: string): IMemoryDatabase => {
  return new MemoryDatabase(context, url);
};
