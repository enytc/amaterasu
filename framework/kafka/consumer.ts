import config from '@config';
import { formatToServicePath } from '@framework/helpers/format-service-name';
import { IConsumer } from "@framework/interfaces/consumer";
import { Context } from "@framework/interfaces/context";

import { avdlToAVSCAsync, SchemaRegistry, SchemaType } from '@kafkajs/confluent-schema-registry';
import { Consumer, ConsumerSubscribeTopics, Kafka, logLevel, Producer } from 'kafkajs';
import path from "path";

export interface IKafkaConsumer {
  setConsumerService: (service: IConsumer) => void;
  connectConsumer: () => Promise<void>;
  disconnectConsumer: () => Promise<void>;
  connectPublisher: () => Promise<void>;
  disconnectPublisher: () => Promise<void>;
  run: () => Promise<void>;
  registerSchemas: (schemaPaths: string[]) => Promise<void>;
  publish: (topic: string, schemaName: string, message: any, headers?: Record<string, string>) => Promise<void>;
}

export class KafkaConsumer implements IKafkaConsumer {
  private readonly context: Context;
  private readonly kafka: Kafka;
  private consumer!: Consumer;
  private producer!: Producer;
  private consumerService!: IConsumer;
  private readonly topics: ConsumerSubscribeTopics;
  private readonly groupId: string;
  private readonly schemaRegistry: SchemaRegistry;
  private readonly schemaIds: Map<string, number> = new Map();

  constructor(context: Context, topics: ConsumerSubscribeTopics, groupId: string) {
    this.context = context;
    this.topics = topics;
    this.groupId = groupId;
    this.schemaRegistry = new SchemaRegistry({ host: config.framework.kafka.schemaRegistryUrl });

    this.kafka = new Kafka({
      brokers: [config.framework.kafka.url],
      logLevel: logLevel.ERROR,
      requestTimeout: config.framework.kafka.requestTimeout,
      connectionTimeout: config.framework.kafka.connectionTimeout,
      enforceRequestTimeout: config.framework.kafka.enforceRequestTimeout,
    });
  }

  public setConsumerService(service: IConsumer) {
    this.consumerService = service;
  };

  public async connectConsumer() {
    this.context.logger.info('Consumer connecting to broker...');

    this.consumer = this.kafka.consumer({
      groupId: this.groupId,
      allowAutoTopicCreation: config.environment.isDev ? true : false,
      maxInFlightRequests: 1,
    });

    await this.consumer.connect();

    this.context.logger.info('Consumer connected successfully');
  }

  public async disconnectConsumer() {
    if (this.consumer) {
      await this.consumer.disconnect();

      this.context.logger.info('Consumer broker connection closed');
    }
  }

  public async connectPublisher() {
    this.context.logger.info('Publisher connecting to broker...');

    this.producer = this.kafka.producer({
      idempotent: true,
      maxInFlightRequests: 1,
      retry: {
        retries: 5,
      },
    });

    await this.producer.connect();

    this.context.logger.info('Publisher connected successfully');
  }

  public async disconnectPublisher() {
    if (this.producer) {
      await this.producer.disconnect();

      this.context.logger.info('Publisher broker connection closed');
    }
  }

  public async registerSchemas(schemaPaths: string[]) {
    for (const schemaPath of schemaPaths) {
      const formattedSchemaPath = formatToServicePath(schemaPath);
      const schema = await avdlToAVSCAsync(path.join(process.cwd(), formattedSchemaPath, '.avdl'));

      this.context.logger.info(`Registering schema: ${schemaPath}...`)

      const { id } = await this.schemaRegistry.register({
        type: SchemaType.AVRO,
        schema: JSON.stringify(schema),
      });

      this.schemaIds.set(schemaPath, id);

      this.context.logger.info(`Schema ${schemaPath} registered successfully`)
    }
  }

  public async publish(topic: string, schemaName: string, message: any, headers?: Record<string, string>) {
    const schemaId = this.schemaIds.get(schemaName);

    if (!schemaId) {
      throw new Error(`Schema ${schemaName} not registered`);
    }

    const encodedMessage = await this.schemaRegistry.encode(schemaId, message);

    await this.producer.send({
      topic,
      messages: [{ value: encodedMessage, headers }],
    });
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

export const createPublisher = async (context: Context): Promise<KafkaConsumer> => {
  const topics = { topics: [] };
  const groupId = "";

  const consumer = new KafkaConsumer(context, topics, groupId);

  await consumer.connectPublisher()

  return consumer
}

export const createConsumer = async (context: Context): Promise<KafkaConsumer> => {
  const serviceName = config.framework.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info(`Loading consumer: ${serviceName}...`)

  const ConsumerService = await import(path.join(process.cwd(), servicePath))
  const consumerService = new ConsumerService()

  context.logger.info(`Consumer ${consumerService.name} loaded successfully`)

  const topics = { topics: [consumerService.topic] };
  const groupId = `${consumerService.topic}-group`;

  const consumer = new KafkaConsumer(context, topics, groupId);

  consumer.setConsumerService(consumerService)

  await consumer.registerSchemas(consumerService.useSchemas)

  const gracefulShutdown = async () => {
    context.logger.info('Shutting down Kafka consumer gracefully...');

    try {
      await consumer.disconnectConsumer();
      await consumer.disconnectPublisher();
    } catch (error) {
      context.logger.error({ error }, 'Error while disconnecting from Kafka:');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return consumer;
};
