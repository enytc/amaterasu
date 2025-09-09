import config from '@config';

import { createConsumer } from '@framework/kafka/consumer';

import * as pino from 'pino';

const logger = pino.default({ name: 'amaterasu', level: config.logger.level });

const main = async () => {
  const applicationLogger = logger.child({
    service_type: config.framework.service.type,
    service_name: config.framework.service.name,
  });

  const context = {
    config: config,
    logger: applicationLogger,
  };

  const consumer = await createConsumer(context);

  await consumer.connectConsumer();

  await consumer.run();
};

main().catch(logger.error);
