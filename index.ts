import config from '@config';

import { exampleHandler } from '@consumers/example.handler';
import { createConsumer } from '@framework/kafka/consumer';
import { SchemaRegistry } from '@kafkajs/confluent-schema-registry';

import * as pino from 'pino';

const logger = pino.default({ name: 'amaterasu', level: config.logger.level });

const topics = { topics: [config.framework.kafka.topic] };
const groupId = config.framework.kafka.groupId;
const brokers = [config.framework.kafka.url];
const schemaRegistry = new SchemaRegistry({ host: config.framework.kafka.schemaRegistryUrl });

const consumer = createConsumer(topics, groupId, brokers, schemaRegistry);

const main = async () => {
  logger.info('Starting consumer...');

  const context = {
    config: config,
    logger: logger
  }

  await consumer.connect();

  logger.info({}, 'Running consumer %s for topic %s within consumer group %s', config.framework.kafka.path, config.framework.kafka.topic, config.framework.kafka.groupId);

  await consumer.run(context, {
    eachMessage: exampleHandler,
  });
};

main().catch(logger.error);
