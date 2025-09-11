// Application imports
import { IConfiguration } from '@config/configuration';
import { IMemoryDatabase } from '@framework/interfaces/memory';
import { IKafkaConsumer } from '@framework/kafka/consumer';

// Module imports
import pino from 'pino/pino';

export type Context = {
  config: IConfiguration;
  logger: pino.Logger;

  // Optional dependencies
  memoryDatabase?: IMemoryDatabase;
  dataStreaming?: IKafkaConsumer;
};
