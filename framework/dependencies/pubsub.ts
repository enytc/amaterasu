// Application imports
// Importing configurations to access environment variables and settings.
// WHY: We need the Redis URL specifically for subscriptions which might be on a different instance.
import configurations from '@config/configuration';
// Importing Context interface to type our dependency injection container context.
// WHY: We need access to the application logger for structured observability.
import { Context } from '@framework/interfaces/context';

// Module imports
// Importing RedisPubSub from graphql-redis-subscriptions.
// WHY: This library implements the PubSubEngine interface required by Apollo Server
// for handling GraphQL subscriptions across multiple server instances via Redis.
import { RedisPubSub } from 'graphql-redis-subscriptions';
// Importing Redis from ioredis.
// WHY: ioredis is highly resilient, supports clusters/sentinels out of the box,
// and is the recommended underlying client for graphql-redis-subscriptions.
import Redis, { RedisOptions } from 'ioredis';

/**
 * Creates a RedisPubSub instance for GraphQL Subscriptions.
 *
 * A production-grade PubSub configuration using ioredis, designed for high throughput
 * and resilience in a distributed environment.
 *
 * WHY THIS EXISTS:
 * In a distributed architecture (e.g., Kubernetes with multiple pods), an in-memory PubSub
 * (like the default GraphQL PubSub) fails because an event published on Pod A won't be seen
 * by a client subscribed to Pod B. RedisPubSub solves this by using Redis as a central message broker.
 *
 * @param context The application context.
 * @returns A configured RedisPubSub instance.
 */
export const createPubSub = (context: Context): RedisPubSub => {
  const redisUrl = configurations.data.redis.subscriptions;

  // Retry strategy for auto-reconnection
  // HOW: We implement an exponential backoff strategy with a cap.
  // WHY: If Redis goes down or during a network partition, we don't want all pods
  // hammering the server with connection attempts instantly (thundering herd).
  const redisOptions: RedisOptions = {
    retryStrategy: (times: number) => {
      // Exponential backoff: 50ms, 100ms, 200ms... up to 5000ms
      const delay = Math.min(Math.pow(2, times) * 50, 5000);
      return delay;
    },
    // We increase max retries per request in case the Redis connection is flaky.
    maxRetriesPerRequest: 5,
    // Enable keep-alive to drop dead connections faster.
    keepAlive: 10000,
  };

  // Create separate clients for publishing and subscribing.
  // WHY: In Redis, once a client issues a SUBSCRIBE command, it enters "subscriber mode"
  // and can only issue commands related to pub/sub. It cannot be used to PUBLISH.
  // Therefore, we must maintain two distinct TCP connections.
  const publisher = new Redis(redisUrl, redisOptions);
  const subscriber = new Redis(redisUrl, redisOptions);

  // --- Publisher Events ---
  // WHY: Deep observability into the publisher connection. If this drops,
  // outgoing events (e.g., "Trade Executed") won't reach the broker.
  publisher.on('connect', () => {
    context.logger.info('Connected to Redis for PubSub publishing');
  });

  publisher.on('close', () => {
    context.logger.debug('Disconnected from Redis publisher. Subscriptions will not emit.');
  });

  publisher.on('reconnecting', (time: number) => {
    context.logger.debug({ delay: time }, 'Reconnecting to Redis publisher...');
  });

  publisher.on('error', (err) => {
    // Only log as error if it's not a generic disconnect, ioredis will auto-reconnect.
    context.logger.error(err, 'PubSub publisher encountered an error');
  });

  // --- Subscriber Events ---
  // WHY: Deep observability into the subscriber connection. If this drops,
  // connected WebSocket clients will silently stop receiving updates.
  subscriber.on('connect', () => {
    context.logger.info('Connected to Redis for PubSub subscribing');
  });

  subscriber.on('close', () => {
    context.logger.debug('Disconnected from Redis subscriber. Clients will miss events.');
  });

  subscriber.on('reconnecting', (time: number) => {
    context.logger.debug({ delay: time }, 'Reconnecting to Redis subscriber...');
  });

  subscriber.on('error', (err) => {
    context.logger.error(err, 'PubSub subscriber encountered an error');
  });

  // Create and return the RedisPubSub instance.
  // HOW: We pass our explicitly configured and monitored ioredis clients.
  return new RedisPubSub({
    publisher,
    subscriber,
  });
};
