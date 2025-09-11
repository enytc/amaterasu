// Application imports
import { IConfiguration } from '@config/configuration';
import { IMemoryDatabase } from '@framework/interfaces/memory';

// Module imports
import pino from 'pino/pino';

export type Context = {
  config: IConfiguration;
  logger: pino.Logger;

  // Databases
  memoryDatabase?: IMemoryDatabase;
};
