import config from '@config';
import { formatServiceName } from '@framework/helpers/format-service-name';
import { IConsumer } from "@framework/interfaces/consumer";
import { Context } from "@framework/interfaces/context";

import { SchemaRegistry } from '@kafkajs/confluent-schema-registry';
import { Consumer, ConsumerSubscribeTopics, Kafka, logLevel } from 'kafkajs';

export interface IKafkaConsumer {
  connectConsumer: () => Promise<void>;
  disconnectConsumer: () => Promise<void>;
  run: () => Promise<void>;
}

export class KafkaConsumer implements IKafkaConsumer {
  private readonly context: Context;
  private readonly kafka: Kafka;
  private readonly consumer: Consumer;
  private readonly consumerService: IConsumer;
  private readonly topics: ConsumerSubscribeTopics;
  private readonly schemaRegistry: SchemaRegistry;

  constructor(context: Context, consumerService: IConsumer, topics: ConsumerSubscribeTopics, groupId: string, brokers: string[]) {
    this.context = context;
    this.topics = topics;
    this.schemaRegistry = new SchemaRegistry({ host: config.framework.kafka.schemaRegistryUrl });

    this.kafka = new Kafka({
      brokers,
      logLevel: logLevel.ERROR,
      requestTimeout: config.framework.kafka.requestTimeout,
      connectionTimeout: config.framework.kafka.connectionTimeout,
      enforceRequestTimeout: config.framework.kafka.enforceRequestTimeout,
    });

    this.consumerService = consumerService;

    this.consumer = this.kafka.consumer({
      groupId,
      allowAutoTopicCreation: config.environment.isDev ? true : false,
      maxInFlightRequests: 1,
    });
  }

  public async connectConsumer() {
    this.context.logger.info('Connecting to broker...');

    await this.consumer.connect();

    this.context.logger.info('Connected successfully');
  }

  public async disconnectConsumer() {
    await this.consumer.disconnect();

    this.context.logger.info('Broker connection closed');
  }

  public async run() {
    const context = this.context;

    const topic = this.topics.topics[0];

    context.logger.info(`Subscribing to topic: ${topic}...`);

    await this.consumer.subscribe(this.topics);

    context.logger.info(`Subscribed to topic: ${topic}`)

    context.logger.info("Starting consumer...")

    await this.consumer.run({
      eachMessage: async (payload) => {
        context.logger.info({ payload }, 'Received message:');

        try {
          if (!payload.message.value) {
            context.logger.error({ payload }, 'Message value is null!');
            return;
          }

          const metadata: Record<string, any> = {};

          if (payload.message.headers) {
            for (const key of Object.keys(payload.message.headers)) {
              const headerValue = payload.message.headers[key];

              if (headerValue) {
                const headerString = headerValue.toString();

                try {
                  metadata[key] = JSON.parse(headerString);
                } catch {
                  // If not valid JSON, fallback to string value
                  metadata[key] = headerString;
                }
              }
            }
          }

          const decodedMessage = {
            ...payload,
            message: {
              ...payload.message,
              value: await this.schemaRegistry.decode(payload.message.value),
            },
          };

          await this.consumerService.processMessage(context, { ...decodedMessage, metadata: metadata });

          await this.consumer.commitOffsets([
            {
              topic: payload.topic,
              partition: payload.partition,
              offset: (Number(payload.message.offset) + 1).toString(),
            },
          ]);

          context.logger.info({ payload: decodedMessage }, 'Message processed successfully:');
        } catch (error) {
          context.logger.error({ payload, error }, 'Error processing message:');
        }
      },
    });
  }
}

export const createConsumer = async (context: Context): Promise<KafkaConsumer> => {
  const serviceName = config.framework.service.name;
  const servicePath = formatServiceName(serviceName);

  context.logger.info(`Loading consumer: ${serviceName}...`)

  const ConsumerService = await import(servicePath)
  const consumerService = new ConsumerService()

  context.logger.info(`Consumer ${consumerService.name} loaded successfully`)

  const topics = { topics: [consumerService.topic] };
  const groupId = `${consumerService.topic}-group`;
  const brokers = [config.framework.kafka.url];

  const consumer = new KafkaConsumer(context, consumerService, topics, groupId, brokers);

  const gracefulShutdown = async () => {
    context.logger.info('Shutting down Kafka consumer gracefully...');

    try {
      await consumer.disconnectConsumer();
    } catch (error) {
      context.logger.error({ error }, 'Error while disconnecting from Kafka:');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return consumer;
};
