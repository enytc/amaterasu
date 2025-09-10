// Application imports
import { IConfiguration } from '@config/configuration';

// Module imports
import pino from 'pino/pino';

export type Context = {
  config: IConfiguration;
  logger: pino.Logger;
};
