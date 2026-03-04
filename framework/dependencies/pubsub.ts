// Application imports
import configurations from '@config/configuration'; // Global config.
import { Context } from '@framework/interfaces/context'; // Application context.

// Module imports
import { RedisPubSub } from 'graphql-redis-subscriptions'; // GraphQL PubSub implementation for Redis.
import Redis from 'ioredis'; // Robust Redis client (required by graphql-redis-subscriptions).

/**
 * Creates a RedisPubSub instance for GraphQL Subscriptions.
 * Uses 'ioredis' for its stability and features required by the subscription library.
 *
 * @param context The application context.
 * @returns A configured RedisPubSub instance.
 */
export const createPubSub = (context: Context): RedisPubSub => {
  const redisUrl = configurations.data.redis.subscriptions;

  // Retry strategy for auto-reconnection
  const redisOptions = {
    retryStrategy: (times: number) => {
      // Exponential backoff: 50ms, 100ms, 150ms... up to 2000ms
      return Math.min(times * 50, 2000);
    },
    // Keep-alive settings can be tuned here if needed
  };

  // Create separate clients for publishing and subscribing as required by Redis PubSub mechanics
  const publisher = new Redis(redisUrl, redisOptions);
  const subscriber = new Redis(redisUrl, redisOptions);

  // --- Publisher Events ---
  publisher.on('connect', () => {
    context.logger.info('Connected to Redis for PubSub publishing');
  });

  publisher.on('close', () => {
    context.logger.warn('Disconnected from Redis with publisher');
  });

  publisher.on('error', (err) => {
    context.logger.error(err, 'PubSub publisher error');
  });

  // --- Subscriber Events ---
  subscriber.on('connect', () => {
    context.logger.info('Connected to Redis for PubSub subscribing');
  });

  subscriber.on('close', () => {
    context.logger.warn('Disconnected from Redis with subscriber');
  });

  subscriber.on('error', (err) => {
    context.logger.error(err, 'PubSub subscriber error');
  });

  return new RedisPubSub({
    publisher,
    subscriber,
  });
};
