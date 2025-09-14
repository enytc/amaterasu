// Application imports
import config from '@config/configuration';
import { captureException, flushErrors } from '@framework/dependencies/error-reporter';
import { createMemoryDatabase } from '@framework/dependencies/memory';
import { createPubSub } from '@framework/dependencies/pubsub';
import { createConsumerIdempotency } from '@framework/helpers/consumer-idempotency';
import { formatToServicePath } from '@framework/helpers/format-service-name';
import { ConsumerPublish, IConsumer, IKafkaConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { avdlToAVSCAsync, SchemaRegistry, SchemaType } from '@kafkajs/confluent-schema-registry';
import { createDependencies } from '@shared/dependencies';
import { Consumer, ConsumerSubscribeTopics, Kafka, logCreator, LogEntry, logLevel, Producer } from 'kafkajs';

// Module imports
import path from 'path';

export class KafkaConsumer implements IKafkaConsumer {
  private readonly context: Context;
  private readonly kafka: Kafka;
  private consumer!: Consumer;
  private producer!: Producer;
  private consumerService!: IConsumer;
  private readonly topics: ConsumerSubscribeTopics;
  private readonly groupId: string;
  private readonly schemaIds: Map<string, number>;
  private readonly schemaRegistry: SchemaRegistry;

  constructor(context: Context, topics: ConsumerSubscribeTopics, groupId: string) {
    this.context = context;
    this.topics = topics;
    this.groupId = groupId;
    this.schemaIds = new Map();
    this.schemaRegistry = new SchemaRegistry({ host: config.framework.kafka.schemaRegistryUrl });

    // Pino Adapter
    const toPinoLevel = (level: logLevel): 'error' | 'warn' | 'info' | 'debug' => {
      switch (level) {
        case logLevel.ERROR:
        case logLevel.NOTHING:
          return 'error';
        case logLevel.WARN:
          return 'warn';
        case logLevel.INFO:
          return 'info';
        case logLevel.DEBUG:
          return 'debug';
        default:
          return 'info';
      }
    };

    // KafkaJS expects a LogCreator: (level) => logFunction
    const PinoLogCreator: logCreator = (_level) => {
      return ({ namespace, level, label, log }: LogEntry) => {
        const { message, ...extra } = log;
        context.logger[toPinoLevel(level)](
          {
            namespace,
            label,
            ...extra,
          },
          message,
        );
      };
    };

    this.kafka = new Kafka({
      clientId: config.framework.service.name,
      brokers: [config.framework.kafka.url],
      logLevel: logLevel.ERROR,
      logCreator: PinoLogCreator,
      requestTimeout: config.framework.kafka.requestTimeout,
      connectionTimeout: config.framework.kafka.connectionTimeout,
      enforceRequestTimeout: config.framework.kafka.enforceRequestTimeout,
    });
  }

  public setConsumerService(service: IConsumer) {
    this.consumerService = service;
  }

  public async connectConsumer() {
    this.context.logger.info('Consumer connecting to broker...');

    this.consumer = this.kafka.consumer({
      groupId: this.groupId,
      allowAutoTopicCreation: config.environment.isDev ? true : false,
      maxInFlightRequests: 1,
      retry: {
        retries: Number.MAX_SAFE_INTEGER,
      },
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
        retries: 8,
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

  public async registerSchemas(schemaPaths: Array<string>) {
    for (const schemaPath of schemaPaths) {
      const formattedSchemaPath = formatToServicePath(schemaPath);
      const fullPath = path.join(process.cwd(), formattedSchemaPath + '.avdl');
      const schema = await avdlToAVSCAsync(fullPath);

      this.context.logger.info(`Registering schema: ${fullPath}...`);

      const { id } = await this.schemaRegistry.register({
        type: SchemaType.AVRO,
        schema: JSON.stringify(schema),
      });

      this.schemaIds.set(schemaPath, id);

      this.context.logger.info(`Schema ${fullPath} with id ${id} registered successfully`);
    }
  }

  public async publish(args: ConsumerPublish) {
    const schemaId = this.schemaIds.get(args.schemaName);

    if (!schemaId) {
      throw new Error(`Schema ${args.schemaName} not registered`);
    }

    const encodedMessage = await this.schemaRegistry.encode(schemaId, args.payload);

    await this.producer.send({
      topic: `${config.namespace}-${args.topic}`,
      messages: [{ value: encodedMessage, headers: args.metadata }],
    });
  }

  public async run() {
    const topic = this.topics.topics[0];

    await this.connectPublisher();

    this.context.logger.info(`Subscribing to topic: ${topic}...`);

    await this.consumer.subscribe(this.topics);

    this.context.logger.info(`Subscribed to topic: ${topic}`);

    this.context.logger.info('Starting consumer...');

    await this.consumer.run({
      eachMessage: async (payload) => {
        this.context.logger = this.context.logger.child({
          consumer_name: this.consumerService.constructor.name,
          consumer_topic: payload.topic,
          consumer_partition: payload.partition,
        });

        this.context.logger.info('New message received');

        try {
          if (!payload.message.value) {
            this.context.logger.error('Message value is null');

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

          this.context.logger.debug({ payload: decodedMessage.message.value }, 'Received message value');
          this.context.logger.debug({ metadata }, 'Received metadata');

          if (metadata.accept_language) {
            this.context.i18n?.setLocale(metadata.accept_language);
          }

          //
          // Consumer Idempotency
          //

          if (!metadata.idempotency_key) {
            this.context.logger.error('Idempotency key is missing in metadata');

            return;
          }

          if (!this.context.memoryDatabase) {
            this.context.logger.error('Memory database is not initialized');

            return;
          }

          // Initialize consumer idempotency manager
          const consumerIdempotency = createConsumerIdempotency(this.context.memoryDatabase);

          // Idempotency Key
          const idempotencyKey = `${decodedMessage.topic}-${metadata.idempotency_key}`;
          // End of Idempotency Key

          this.context.logger = this.context.logger.child({ consumer_idempotency_key: idempotencyKey });

          // Check if event is already processed
          const isProcessing = await consumerIdempotency.checkEventStatus(idempotencyKey, 'processing');

          if (isProcessing) {
            this.context.logger.warn(`Event with idempotency key ${idempotencyKey} is already being processed by another consumer`);

            return;
          }

          //
          // Process message
          //

          const commitOffsets = async () => {
            await this.consumer.commitOffsets([
              {
                topic: payload.topic,
                partition: payload.partition,
                offset: (Number(payload.message.offset) + 1).toString(),
              },
            ]);
          };

          try {
            // Check if event is already processed
            const alreadyProcessed = await consumerIdempotency.checkEventStatus(idempotencyKey, 'processed');

            if (alreadyProcessed) {
              this.context.logger.warn(`Event with idempotency key ${idempotencyKey} has already been processed, propagating message...`);

              const eventData = await consumerIdempotency.getEventData(idempotencyKey);

              await this.publish({
                topic: eventData?.next_topic || '',
                schemaName: eventData?.next_schema_name || '',
                payload: eventData?.output ? JSON.parse(eventData.output) : {},
                metadata: JSON.parse(eventData?.metadata || '{}'),
              });

              await commitOffsets();

              this.context.logger.info('Message propagated successfully');

              return;
            }

            // Create event in processing state
            await consumerIdempotency.createEvent(idempotencyKey, {
              topic: decodedMessage.topic,
              next_topic: '',
              next_schema_name: '',
              input: JSON.stringify(decodedMessage.message.value),
              output: '',
              metadata: JSON.stringify(metadata),
            });

            // Process message
            this.context.logger.info('Processing message...');

            const response = await this.consumerService.processMessage(
              { ...this.context, dataStreaming: this },
              { topic: decodedMessage.topic, partition: decodedMessage.partition, payload: decodedMessage.message.value, metadata: metadata },
            );

            // Mark event as processed
            await consumerIdempotency.markEventAsProcessed(idempotencyKey, {
              topic: decodedMessage.topic,
              next_topic: response.topic || '',
              next_schema_name: response.schemaName || '',
              input: JSON.stringify(decodedMessage.message.value),
              output: response.payload ? JSON.stringify(response.payload) : '',
              metadata: JSON.stringify(metadata),
            });

            await commitOffsets();

            if (response.topic && response.schemaName && response.payload) {
              this.context.logger.info(`Publishing message to topic ${response.topic} with schema ${response.schemaName}`);

              await this.publish({
                topic: response.topic,
                schemaName: response.schemaName,
                payload: response.payload,
                metadata: response.metadata || {},
              });

              this.context.logger.info(`Message to topic ${response.topic} with schema ${response.schemaName} sent successfully`);
            } else {
              this.context.logger.info('No response given');
            }
          } catch (error) {
            // Send to dead-letter topic
            await this.publish({
              topic: config.framework.kafka.deadLetterTopic,
              schemaName: config.framework.kafka.deadLetterSchemaName,
              payload: {
                topic: decodedMessage.topic,
                partition: decodedMessage.partition,
                offset: decodedMessage.message.offset,
                payload: decodedMessage.message.value,
                metadata: metadata,
                error: (error as Error).message,
                error_stack: (error as Error).stack || '',
              },
              metadata: {
                idempotency_key: metadata.idempotency_key || '',
                retries: metadata.retries ? String(Number(metadata.retries) + 1) : '1',
              },
            });

            await commitOffsets();

            throw error;
          }

          //
          // End of message processing
          //

          this.context.logger.info('Message processed successfully');

          //
          // End of Consumer Idempotency
          //
        } catch (error) {
          this.context.logger.error(error, 'Error processing message');

          const errorID = captureException(error);

          this.context.logger.error({ error_id: errorID }, 'Error sent to error reporter');
        }
      },
    });

    this.context.logger.info(`Waiting for messages at topic ${topic}...`);
  }
}

export const createPublisher = async (context: Context): Promise<KafkaConsumer> => {
  const topics = { topics: [] };
  const groupId = '';

  const consumer = new KafkaConsumer(context, topics, groupId);

  await consumer.connectPublisher();

  return consumer;
};

export const createConsumer = async (context: Context): Promise<KafkaConsumer> => {
  const serviceName = config.framework.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading consumer...');

  const ConsumerService = await import(path.join(process.cwd(), servicePath));
  const consumerService = new ConsumerService.default();

  context.logger.info(`Consumer ${consumerService.constructor.name} loaded successfully`);

  const topic = `${config.namespace}-${consumerService.topic}`;
  const topics = { topics: [topic] };
  const groupId = `${topic}-group`;

  const deps = createDependencies(context);

  context = await deps.load();

  await context.database?.connect();

  const memoryDatabase = createMemoryDatabase(context, config.framework.redis.audit);

  await memoryDatabase.connect();

  const pubSub = createPubSub(context);

  context = { ...context, memoryDatabase, pubSub };

  const consumer = new KafkaConsumer(context, topics, groupId);

  context.logger.info('Setting consumer service...');

  consumer.setConsumerService(consumerService);

  context.logger.info('Consumer service defined');

  context.logger.info('Registering schemas...');

  const schemas = consumerService.useSchemas;

  await consumer.registerSchemas([...schemas, config.framework.kafka.deadLetterSchemaName]);

  context.logger.info('Schemas registered');

  const gracefulShutdown = async () => {
    context.logger.info('Shutting down Kafka consumer gracefully...');

    try {
      await consumer.disconnectConsumer();
      await consumer.disconnectPublisher();
      await memoryDatabase.disconnect();
      await deps.close();
      await flushErrors();

      context.logger.info('Kafka consumer shutdown complete');
    } catch (error) {
      context.logger.error(error, 'Error while disconnecting from Kafka');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return consumer;
};
