import { IConfiguration } from '@config/configuration';

import pino from 'pino/pino';

export type Context = {
  config: IConfiguration;
  logger: pino.Logger;
};
