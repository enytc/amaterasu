// Application imports
import configurations from '@config/configuration';
import { Context } from '@framework/interfaces/context';

//Module imports
import { RedisPubSub } from 'graphql-redis-subscriptions';
import Redis from 'ioredis';

export const createPubSub = (context: Context): RedisPubSub => {
  const redisUrl = configurations.framework.redis.subscriptions;

  const redisOptions = {
    retryStrategy: (times: number) => Math.min(times * 50, 2000),
  };

  const publisher = new Redis(redisUrl, redisOptions);
  const subscriber = new Redis(redisUrl, redisOptions);

  publisher.on('connect', () => {
    context.logger.info('Connected to Redis for PubSub publishing');
  });

  publisher.on('disconnect', () => {
    context.logger.warn('Disconnected from Redis with publisher');
  });

  publisher.on('error', (err) => {
    context.logger.error(err, 'PubSub publisher error');
  });

  subscriber.on('connect', () => {
    context.logger.info('Connected to Redis for PubSub subscribing');
  });

  subscriber.on('disconnect', () => {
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
