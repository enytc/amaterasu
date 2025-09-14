// Application imports
import { IConfiguration } from '@config/configuration';
import { IKafkaConsumer } from '@framework/interfaces/consumer';
import { IDatabase } from '@framework/interfaces/database';
import { IInternationalization } from '@framework/interfaces/i18n';
import { IMemoryDatabase } from '@framework/interfaces/memory';

// Module imports
import { RedisPubSub } from 'graphql-redis-subscriptions';
import pino from 'pino/pino';

export type Context = {
  config: IConfiguration;
  logger: pino.Logger;

  // Optional dependencies
  i18n?: IInternationalization;
  database?: IDatabase;
  memoryDatabase?: IMemoryDatabase;
  dataStreaming?: IKafkaConsumer;
  pubSub?: RedisPubSub;
};
