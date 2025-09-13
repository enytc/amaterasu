// Application imports
import { IConfiguration } from '@config/configuration';
import { IKafkaConsumer } from '@framework/interfaces/consumer';
import { IMemoryDatabase } from '@framework/interfaces/memory';

// Module imports
import { RedisPubSub } from 'graphql-redis-subscriptions';

// Module imports
import pino from 'pino/pino';

export type Context = {
  config: IConfiguration;
  logger: pino.Logger;

  // Optional dependencies
  memoryDatabase?: IMemoryDatabase;
  dataStreaming?: IKafkaConsumer;
  pubSub?: RedisPubSub;
};
