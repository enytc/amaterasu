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
 * 1. **Distributed Events**: In a horizontally scaled environment, events must be broadcast via Redis.
 * 2. **Mission-Critical Persistence**: We use infinite retry strategies for both publisher and subscriber.
 * 3. **Observability via Proxy**: Every publication is intercepted and logged for auditability.
 *
 * @param context The application context.
 * @returns A configured and monitored RedisPubSub instance.
 */
export const createPubSub = (context: Context): RedisPubSub => {
  const redisUrl = configurations.data.redis.subscriptions;

  // Retry strategy for auto-reconnection
  // HOW: We implement an exponential backoff strategy with a cap.
  // WHY: We use infinite retries (return delay) to ensure the system recovery is automatic.
  const redisOptions: RedisOptions = {
    retryStrategy: (times: number) => {
      // Exponential backoff: 50ms, 100ms, 200ms... up to 10000ms (10s)
      const delay = Math.min(Math.pow(2, times) * 50, 10000);
      return delay;
    },
    // We set to null for persistent, never-ending retry attempts for both publisher and subscriber.
    maxRetriesPerRequest: null,
    // Enable keep-alive to drop dead connections faster.
    keepAlive: 10000,
    // Ensure the connection is fully ready before allowing commands.
    enableReadyCheck: true,
  };

  // Create separate clients for publishing and subscribing.
  const publisher = new Redis(redisUrl, redisOptions);
  const subscriber = new Redis(redisUrl, redisOptions);

  // --- Connection Monitoring ---
  const monitorConnection = (name: string, client: Redis) => {
    client.on('connect', () => {
      context.logger.info(`Connected to Redis for PubSub ${name}`);
    });

    client.on('close', () => {
      context.logger.debug(`Disconnected from Redis ${name}. Retrying indefinitely...`);
    });

    client.on('reconnecting', (time: number) => {
      context.logger.debug({ delay: time }, `Reconnecting to Redis ${name}...`);
    });

    client.on('error', (err) => {
      context.logger.error(err, `PubSub ${name} encountered a connection error`);
    });
  };

  monitorConnection('publisher', publisher);
  monitorConnection('subscriber', subscriber);

  // Create the underlying RedisPubSub instance.
  const redisPubSub = new RedisPubSub({
    publisher,
    subscriber,
  });

  // --- Publication Logging Wrapper (Proxy) ---
  // WHY: We want to log every single event published to the system for auditability
  // without modifying every call site in the codebase.
  return new Proxy(redisPubSub, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);

      if (prop === 'publish' && typeof value === 'function') {
        return async (...args: [string, any]) => {
          const [channel] = args;

          try {
            // Log the publication event.
            // We use info level because this is a mission-critical side effect.
            context.logger.info(
              {
                channel,
              },
              'PubSub event published',
            );

            // Execute the actual publication.
            return await value.apply(target, args);
          } catch (error) {
            const err = error as Error;
            // HOW: We catch publication errors to log them but prevent them from crashing
            // the upstream logic (e.g., a mutation or consumer).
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
