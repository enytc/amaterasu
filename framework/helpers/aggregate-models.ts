// Module imports
import { promises as fsPromises } from 'fs';
import { glob } from 'glob';
import * as pino from 'pino';

const logger = pino.default({ name: 'amaterasu', level: process.env['LOG_LEVEL'] || 'info' });

const main = async () => {
  logger.info('Aggregating models...');

  const modelPaths = await glob(`${process.cwd()}/domains/**/models/*.prisma`);

  logger.info({ modelPaths }, 'Found model files');

  const baseSchema = `${process.cwd()}/base.prisma`;
  const destinationSchema = `${process.cwd()}/prisma/schema.prisma`;

  const data = await fsPromises.readFile(baseSchema, 'utf8');

  logger.info({ baseSchema }, 'Reading base schema');

  logger.info({ destinationSchema }, 'Writing aggregated schema');

  await fsPromises.writeFile(destinationSchema, data + '\n', 'utf8');

  for (const modelPath of modelPaths) {
    const modelData = await fsPromises.readFile(modelPath, 'utf8');

    await fsPromises.appendFile(destinationSchema, modelData, 'utf8');
  }

  logger.info('Model aggregation complete');
};

const globalErrorHandler = (error: Error) => {
  logger.error(error, 'An error occured in the main entrypoint');
};

main().catch(globalErrorHandler);
