// Module imports
import configurations from '@config/configuration'; // Global configuration to access Redis connection strings.
import { Context } from '@framework/interfaces/context'; // Application context for logging and dependency access.
import { RedisPubSub } from 'graphql-redis-subscriptions'; // The core engine for GraphQL Subscriptions over Redis.
import Redis, { RedisOptions } from 'ioredis'; // Resilient Redis client with cluster and sentinel support.

/**
 * createPubSub
 *
 * Factory function that instantiates and configures a RedisPubSub engine.
 *
 * HOW IT WORKS:
 * 1. Retrieves the dedicated Subscription Redis URL from the global config.
 * 2. Initializes two independent 'ioredis' clients (publisher and subscriber) to avoid command interference.
 * 3. Implements an exponential backoff retry strategy for automatic recovery from network partitions.
 * 4. Wraps the resulting instance in a JavaScript Proxy to intercept and log all 'publish' events.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Horizontal Scalability:** Using Redis as a message bus allows GraphQL subscriptions to work across multiple Node.js instances.
 * 2. **Resilience:** 'maxRetriesPerRequest: null' and infinite 'retryStrategy' ensure the app heals itself if the Redis cluster moves or restarts.
 * 3. **Transparency/Auditability:** The Proxy wrapper provides a centralized point for observability, ensuring we can track system events without cluttering business logic.
 * 4. **Resource Management:** Separating publisher and subscriber is a best practice to prevent head-of-line blocking during heavy message bursts.
 *
 * @param context Application context for logging.
 * @returns A production-ready, proxied RedisPubSub instance.
 */
export const createPubSub = (context: Context): RedisPubSub => {
  // Use a dedicated Redis URL for subscriptions to isolate pub/sub traffic from caching.
  const redisUrl = configurations.data.redis.subscriptions;

  // Configuration for the ioredis clients.
  const redisOptions: RedisOptions = {
    /**
     * retryStrategy
     *
     * Defines how the client should reconnect when the connection is lost.
     * WHY: We use an infinite retry loop with exponential backoff (capped at 10s) to guarantee eventual consistency.
     */
    retryStrategy: (times: number): number => {
      const delay = Math.min(Math.pow(2, times) * 50, 10000);
      return delay;
    },

    // WHY: In a subscription context, we'd rather wait indefinitely for Redis to return than fail a critical event broadcast.
    maxRetriesPerRequest: null,

    // WHY: Detecting dead TCP connections early prevents "zombie" subscribers that consume memory but receive no data.
    keepAlive: 10000,

    // WHY: Ensures the client has performed a PING/PONG and is ready for traffic before any commands are queued.
    enableReadyCheck: true,
  };

  /**
   * Initialize separate clients.
   * WHY: Redis protocol requires a dedicated connection for blocking 'SUBSCRIBE' commands.
   */
  const publisher = new Redis(redisUrl, redisOptions);
  const subscriber = new Redis(redisUrl, redisOptions);

  /**
   * monitorConnection
   *
   * Attaches event listeners to log the lifecycle of the Redis connections.
   * WHY: Provides immediate visibility into the health of our real-time event bus.
   *
   * @param name Friendly name for the client (publisher/subscriber).
   * @param client The ioredis instance.
   */
  const monitorConnection = (name: string, client: Redis): void => {
    client.on('connect', () => {
      context.logger.info(`Connected to Redis for PubSub ${name}`);
    });

    client.on('close', () => {
      context.logger.debug(`Disconnected from Redis ${name}. Retrying indefinitely...`);
    });

    client.on('reconnecting', (time: number) => {
      context.logger.debug({ delay: time }, `Reconnecting to Redis ${name}...`);
    });

    client.on('error', (err: Error) => {
      context.logger.error(err, `PubSub ${name} encountered a connection error`);
    });
  };

  // Attach monitors to both pipelines.
  monitorConnection('publisher', publisher);
  monitorConnection('subscriber', subscriber);

  // Instantiate the core engine.
  const redisPubSub = new RedisPubSub({
    publisher,
    subscriber,
  });

  /**
   * Proxy Factory
   *
   * Wraps the RedisPubSub instance to intercept method calls.
   * WHY: Enables cross-cutting concerns (logging) without violating the Open/Closed principle.
   */
  return new Proxy(redisPubSub, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);

      // Intercept the 'publish' method specifically.
      if (prop === 'publish' && typeof value === 'function') {
        return async (...args: [string, any]) => {
          const [channel] = args;

          try {
            // WHY: High-level system audit. Knowing WHAT was published and WHERE is critical for debugging distributed race conditions.
            context.logger.info({ channel }, 'PubSub event published');

            // Explicitly call the original implementation.
            return await value.apply(target, args);
          } catch (error) {
            const err = error as Error;
            // HOW: We log the failure but maintain the original error flow to let the caller handle it.
            context.logger.debug({ error: err }, 'PubSub publication internal details');
            context.logger.error({ message: err.message, channel }, 'Failed to publish PubSub event');
            throw error;
          }
        };
      }

      return value;
    },
  });
};
