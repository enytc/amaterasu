// Module imports
import { promises as fsPromises } from 'fs';
import { glob } from 'glob';
import path from 'path';
import * as pino from 'pino';

const logger = pino.default({ name: 'amaterasu', level: process.env['LOG_LEVEL'] || 'info' });

const main = async () => {
  logger.info('Aggregating models...');

  const modelPaths = await glob(`${process.cwd()}/domains/**/models/*.prisma`);

  logger.info({ modelPaths }, 'Found model files');
};

const globalErrorHandler = (error: Error) => {
  logger.error(error, 'An error occured in the main entrypoint');
};

main().catch(globalErrorHandler);
