import config from '@config';

import { createConsumer } from '@framework/kafka/consumer';

import * as pino from 'pino';

const logger = pino.default({ name: 'amaterasu', level: config.logger.level });

const main = async () => {
  logger.info('Starting consumer...');

  const context = {
    config: config,
    logger: logger
  }

  const consumer = await createConsumer(context);

  await consumer.connectConsumer();

  await consumer.run();
};

main().catch(logger.error);
