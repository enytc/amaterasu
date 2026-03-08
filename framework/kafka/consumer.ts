// Application imports
import config from '@config/configuration'; // Import global configuration to access Kafka, Redis, and service settings.
import { captureException, flushErrors } from '@framework/dependencies/error-reporter'; // Import error reporting tools (Sentry) for observability.
import { createMemoryDatabase } from '@framework/dependencies/memory'; // Factory to create a Redis/DragonflyDB client for state management.
import { createPubSub } from '@framework/dependencies/pubsub'; // Factory to create a PubSub instance for internal event broadcasting.
import { createConsumerIdempotency } from '@framework/helpers/consumer-idempotency'; // Helper to manage idempotency state (deduplication).
import { formatToServicePath } from '@framework/helpers/format-service-name'; // Helper to normalize service names into file paths.
import { maskData } from '@framework/helpers/mask-data'; // Helper to mask sensitive data in logs.
import { ConsumerPublish, IConsumer, IKafkaConsumer } from '@framework/interfaces/consumer'; // Type definitions for the consumer interface.
import { Context } from '@framework/interfaces/context'; // Type definition for the application context (dependency injection container).
import { avdlToAVSCAsync, SchemaRegistry, SchemaType } from '@kafkajs/confluent-schema-registry'; // Tools for interacting with the Confluent Schema Registry (Avro).
import { createDependencies } from '@shared/dependencies'; // Factory to load shared domain dependencies.
import { CompressionTypes, Consumer, ConsumerSubscribeTopics, Kafka, logCreator, LogEntry, logLevel, Producer } from 'kafkajs'; // KafkaJS client and types.

// Module imports
import path from 'path'; // Node.js built-in module for handling file paths.
import { ConnectionOptions } from 'tls'; // Node TLS Connection Options

/**
 * KafkaConsumer Class
 * Implements a production-ready, battle-tested Kafka consumer and producer wrapper.
 * Designed for hyper-scale with features like GZIP compression, idempotency, and manual offset management.
 */
export class KafkaConsumer implements IKafkaConsumer {
  private readonly context: Context; // The global application context (logger, db, etc.).
  private readonly kafka: Kafka; // The low-level KafkaJS client instance.
  private consumer!: Consumer; // The Kafka consumer instance (initialized in connectConsumer).
  private producer!: Producer; // The Kafka producer instance (initialized in connectPublisher).
  private consumerService!: IConsumer; // The specific business logic handler for this consumer.
  private readonly topics: ConsumerSubscribeTopics; // Configuration for topics to subscribe to.
  private readonly groupId: string; // The consumer group ID for load balancing.
  private readonly schemaIds: Map<string, number>; // Local cache of Schema Registry IDs to reduce network calls.
  private readonly schemaRegistry: SchemaRegistry; // Client for the Schema Registry.
  private isConnected = false; // Internal flag to track producer connection status.

  /**
   * Constructor initializes the Kafka client with robust configuration.
   * @param context Application context for logging and config access.
   * @param topics List of topics to subscribe to.
   * @param groupId Consumer group ID.
   */
  constructor(context: Context, topics: ConsumerSubscribeTopics, groupId: string) {
    this.context = context;
    this.topics = topics;
    this.groupId = groupId;
    this.schemaIds = new Map(); // Initialize empty schema cache.
    this.schemaRegistry = new SchemaRegistry({ host: config.data.kafka.schemaRegistryUrl }); // Initialize Schema Registry client.

    /**
     * Adapter to map KafkaJS log levels to the application's Pino logger levels.
     * KafkaJS uses custom integer levels; Pino uses string levels.
     */
    const toPinoLevel = (level: logLevel): 'error' | 'warn' | 'info' | 'debug' => {
      switch (level) {
        case logLevel.ERROR:
        case logLevel.NOTHING:
          return 'error'; // Critical errors.
        case logLevel.WARN:
          return 'warn'; // Warnings (e.g., connection retries).
        case logLevel.INFO:
          return 'info'; // General operational info.
        case logLevel.DEBUG:
          return 'debug'; // Detailed debugging info.
        default:
          return 'info'; // Fallback.
      }
    };

    /**
     * Custom LogCreator for KafkaJS to pipe logs into the centralized Pino logger.
     * Ensures all logs (app and infrastructure) are structured and searchable in one place.
     */
    const PinoLogCreator: logCreator = (_level) => {
      return ({ namespace, level, label, log }: LogEntry) => {
        const { message, ...extra } = log; // Destructure message from metadata.
        context.logger[toPinoLevel(level)](
          {
            namespace, // KafkaJS component (e.g., 'Connection', 'Consumer').
            label,
            ...extra,
          },
          message,
        );
      };
    };

    /**
     * Define the TLS Configuration if certificates are present.
     */
    let sslOptions: ConnectionOptions | undefined;

    if (config.data.kafka.caCert && config.data.kafka.accessCert && config.data.kafka.accessKey) {
      sslOptions = {
        rejectUnauthorized: true,
        ca: [config.data.kafka.caCert],
        cert: config.data.kafka.accessCert,
        key: config.data.kafka.accessKey,
      };
    }

    /**
     * Initialize the Kafka client.
     * Configured for resilience and production observation.
     */
    this.kafka = new Kafka({
      clientId: config.core.service.name, // Unique ID for this client instance.
      brokers: [config.data.kafka.url], // List of seed brokers.
      ssl: sslOptions, // Inject SSL connection profile.
      logLevel: logLevel.ERROR, // Only log errors by default to reduce noise in high-throughput logs.
      logCreator: PinoLogCreator, // Use the custom Pino adapter.
      requestTimeout: config.data.kafka.requestTimeout, // Time to wait for a response before timing out.
      connectionTimeout: config.data.kafka.connectionTimeout, // Time to wait for a connection establishment.
      enforceRequestTimeout: config.data.kafka.enforceRequestTimeout, // Strictly enforce timeouts on requests.
      retry: {
        initialRetryTime: 300,
        retries: 10,
      },
    });
  }

  /**
   * Registers the business logic handler (Consumer Service) for this consumer.
   * @param service The implementation of IConsumer.
   */
  public setConsumerService(service: IConsumer) {
    this.consumerService = service;
  }

  /**
   * Establishes the connection for the Consumer group.
   * Configures retry policies and isolation levels.
   */
  public async connectConsumer() {
    this.context.logger.info('Consumer connecting to broker...');

    this.consumer = this.kafka.consumer({
      groupId: this.groupId, // Defines the consumer group for balancing partitions.
      allowAutoTopicCreation: config.core.environment.isDev ? true : false, // CRITICAL: Disable auto-creation in Prod to prevent accidents.
      maxInFlightRequests: 5, // Increased to allow concurrent heartbeats/metadata requests while maintaining processing flow.
      sessionTimeout: 60000, // Wait up to 60s before considering a consumer dead (increased for resilience).
      rebalanceTimeout: 120000, // Allow up to 120s for the group to rebalance (increased for resilience).
      retry: {
        retries: Number.MAX_SAFE_INTEGER, // Infinite retries for connection issues to ensure the service recovers.
      },
      readUncommitted: false, // ISOLATION LEVEL: 'read_committed'. Only read messages from committed transactions.
      heartbeatInterval: 6000, // Frequent heartbeats to detect failures quickly (increased proportionally to sessionTimeout).
    });

    await this.consumer.connect(); // Perform the network connection.

    this.context.logger.info('Consumer connected successfully');
  }

  /**
   * Gracefully disconnects the consumer.
   */
  public async disconnectConsumer() {
    if (this.consumer) {
      await this.consumer.disconnect(); // Leave the group and close sockets.

      this.context.logger.info('Consumer broker connection closed');
    }
  }

  /**
   * Establishes the connection for the Producer.
   * Configures idempotency and resilience.
   */
  public async connectPublisher() {
    this.context.logger.info('Publisher connecting to broker...');

    this.producer = this.kafka.producer({
      idempotent: true, // CRITICAL: Enables Exactly-Once semantics at the producer level (prevents dupes on retry).
      allowAutoTopicCreation: config.core.environment.isDev ? true : false, // Prevent auto-creation.
      retry: {
        retries: Number.MAX_SAFE_INTEGER, // Infinite retries. With idempotence, this is safe and recommended.
      },
      // Note: We do NOT set maxInFlightRequests to 1 here.
      // With idempotent: true, Kafka allows up to 5 in-flight requests while maintaining order.
      // This allows for pipeline parallelism, significantly improving throughput for hyper-scale.
    });

    // Track connection state for health checks.
    this.producer.on(this.producer.events.CONNECT, () => {
      this.isConnected = true;
    });

    this.producer.on(this.producer.events.DISCONNECT, () => {
      this.isConnected = false;
    });

    await this.producer.connect();

    this.context.logger.info('Publisher connected successfully');
  }

  /**
   * Gracefully disconnects the producer.
   */
  public async disconnectPublisher() {
    if (this.producer) {
      await this.producer.disconnect();

      this.isConnected = false;

      this.context.logger.info('Publisher broker connection closed');
    }
  }

  /**
   * Registers Avro schemas with the Schema Registry.
   * Caches the Schema IDs locally to optimize performance (avoiding HTTP calls on every publish).
   * @param schemaPaths List of schema names/paths to register.
   */
  public async registerSchemas(schemaPaths: Array<string>) {
    for (const schemaPath of schemaPaths) {
      this.context.logger.debug({ schemaName: schemaPath }, 'Started registering schema...');

      const formattedSchemaPath = formatToServicePath(schemaPath); // Convert 'dot.notation' to 'slash/path'.
      const fullPath = path.join(process.cwd(), formattedSchemaPath + '.avdl'); // Resolve absolute file path.
      const schema = await avdlToAVSCAsync(fullPath); // Compile AVDL (IDL) to AVSC (JSON Schema).

      let id: number;

      const registration = await this.schemaRegistry.register({
        type: SchemaType.AVRO, // Specify schema type.
        schema: JSON.stringify(schema), // Send schema as string.
      });

      id = registration.id;

      this.schemaIds.set(schemaPath, id); // Cache the ID mapped to the schema name.

      this.context.logger.info({ schemaName: schemaPath, id }, 'Finished registering schema successfully');
    }
  }

  /**
   * Publishes a message to a Kafka topic using Avro serialization.
   * @param args The payload, topic, schema, and metadata.
   */
  public async publish(args: ConsumerPublish) {
    const schemaId = this.schemaIds.get(args.schemaName); // Retrieve cached Schema ID.

    if (!schemaId) {
      this.context.logger.error({ schemaName: args.schemaName, registeredSchemas: Array.from(this.schemaIds.keys()) }, 'Schema lookup failed');
      throw new Error(`Schema ${args.schemaName} not registered`); // Fail fast if schema is missing.
    }

    // Serialize payload to Avro binary format using the ID.
    const encodedMessage = await this.schemaRegistry.encode(schemaId, args.payload);

    // Construct sanitized headers. Kafka requires string or Buffer values.
    const headers: Record<string, string> = {};
    if (args.metadata) {
      for (const [key, value] of Object.entries(args.metadata)) {
        headers[key] = String(value);
      }
    }

    // Construct the final namespaced topic.
    // WHY: We check if the topic already starts with the namespace to prevent double-prefixing
    // (e.g. for dead-letter topic which is already namespaced in configuration).
    const namespacedTopic = args.topic.startsWith(`${config.core.namespace}-`) ? args.topic : `${config.core.namespace}-${args.topic}`;

    await this.producer.send({
      topic: namespacedTopic,
      compression: CompressionTypes.GZIP,
      messages: [{ value: encodedMessage, headers }],
    });
  }

  /**
   * Health check for the publisher connection.
   */
  public async isHealthy(): Promise<boolean> {
    return this.isConnected;
  }

  /**
   * Main execution loop for the Consumer.
   * Subscribes to topics and handles message processing, idempotency, and error handling.
   */
  public async run() {
    const topic = this.topics.topics[0]; // Currently assumes single-topic subscription per consumer service.

    await this.connectPublisher(); // Connect producer first (needed for DLQ and responses).

    this.context.logger.info(`Subscribing to topic: ${topic}...`);

    await this.consumer.subscribe({ ...this.topics, fromBeginning: true }); // Subscribe to the topic(s).

    this.context.logger.info(`Subscribed to topic: ${topic}`);

    this.context.logger.info('Starting consumer...');

    /**
     * Run the consumer loop.
     * 'eachMessage' handles one message at a time sequentially.
     */
    await this.consumer.run({
      eachMessage: async (payload) => {
        // Create a local child context with logger specific to this message to prevent pollution in concurrent environments.
        const messageContext: Context = {
          ...this.context,
          logger: this.context.logger.child({
            consumer_name: this.consumerService.constructor.name,
            consumer_topic: payload.topic,
            consumer_partition: payload.partition,
          }),
        };

        /**
         * Helper to explicitly commit the offset of the current message.
         * We verify 'at-least-once' semantics by committing ONLY after successful processing or DLQ handoff.
         */
        const commitOffsets = async () => {
          await this.consumer.commitOffsets([
            {
              topic: payload.topic,
              partition: payload.partition,
              offset: (Number(payload.message.offset) + 1).toString(), // Commit next offset.
            },
          ]);
        };

        this.context.logger.info('New message received');

        try {
          // Safety check: Ensure message has content.
          if (!payload.message.value) {
            messageContext.logger.error('Message value is null');

            await commitOffsets(); // Skip empty message to avoid blocking.

            return;
          }

          // Parse headers into a metadata object.
          // WHY: We treat all headers as strings. We removed JSON.parse because it could
          // accidentally coerce numeric IDs (like user_id) into JS numbers, which break
          // downstream Kafka publishing (which expects strings/Buffers).
          const metadata: Record<string, string> = {};

          if (payload.message.headers) {
            for (const key of Object.keys(payload.message.headers)) {
              const headerValue = payload.message.headers[key];

              if (headerValue) {
                metadata[key] = headerValue.toString();
              }
            }
          }

          // Decode the Avro-encoded message value.
          const decodedMessage = {
            ...payload,
            message: {
              ...payload.message,
              value: await this.schemaRegistry.decode(payload.message.value),
            },
          };

          this.context.logger.debug({ payload: maskData(decodedMessage.message.value) }, 'Received message value');
          this.context.logger.debug({ metadata: maskData(metadata) }, 'Received metadata');

          // Propagate locale from upstream if present.
          if (metadata.accept_language) {
            this.context.i18n?.setLocale(metadata.accept_language as string);
          }

          //
          // Authorization & Identification Strategy
          // We rely on 'user_id' for tracking and auditing.
          // We assume the upstream publisher has validated identity.
          //

          // Check for user_id. This is strict to ensure all events are attributable.
          if (!metadata.user_id) {
            messageContext.logger.error('UserId is missing in metadata');

            await commitOffsets(); // Reject message without user context to prevent anonymous actions.

            return;
          }

          //
          // Consumer Idempotency Strategy
          // Prevents duplicate processing of the same event.
          //

          // Idempotency key is required to track unique events.
          if (!metadata.idempotency_key) {
            messageContext.logger.error('Idempotency key is missing in metadata');

            await commitOffsets(); // Reject message.

            return;
          }

          // Ensure memory database (Redis/Dragonfly) is available.
          if (!messageContext.memoryDatabase) {
            messageContext.logger.error('Memory database is not initialized');

            return; // Do NOT commit. Retry until DB is back (infinite retry loop).
          }

          // Initialize idempotency helper.
          const consumerIdempotency = createConsumerIdempotency(messageContext.memoryDatabase);

          // Construct a globally unique key for this specific step: Topic + ID + Retries.
          // WHY: Including the retry count ensures that each DLQ retry is treated as a unique step.
          // This allows the processor to back off correctly instead of hitting the 'alreadyProcessed'
          // block and infinitely replaying the same failure.
          const idempotencyKey = `${decodedMessage.topic}-${metadata.idempotency_key as string}-${metadata.retries || '0'}`;

          // Add traceability to the message-specific logger.
          const consumerLogger = messageContext.logger.child({ consumer_idempotency_key: idempotencyKey });
          (messageContext as any).consumerLogger = consumerLogger; // Store for catch block access.

          try {
            // Check if this specific event has already been fully processed.
            const alreadyProcessed = await consumerIdempotency.checkEventStatus(idempotencyKey, 'processed');

            if (alreadyProcessed) {
              messageContext.logger.warn(`Event with idempotency key ${idempotencyKey} has already been processed, propagating message...`);

              // Retrieve the stored output from the previous successful run.
              const eventData = await consumerIdempotency.getEventData(idempotencyKey);

              // If there was a next step (output), reproduce the propagation.
              if (eventData?.next_topic && eventData?.next_schema_name && eventData.output) {
                try {
                  await this.publish({
                    topic: eventData.next_topic,
                    schemaName: eventData.next_schema_name,
                    payload: JSON.parse(eventData.output),
                    // CRITICAL: Propagate user_id and idempotency_key for chain continuity.
                    metadata: {
                      ...JSON.parse(eventData.metadata || '{}'),
                      user_id: metadata.user_id,
                      idempotency_key: metadata.idempotency_key,
                    },
                  });

                  consumerLogger.info('Message re-propagated successfully from idempotency record');
                } catch (publishError) {
                  consumerLogger.error(publishError, 'Failed to re-propagate message after idempotency match');
                  // We throw here to avoid committing the offset if re-propagation failed.
                  throw publishError;
                }
              } else {
                consumerLogger.info('Event marked as processed but no propagation was required');
              }

              await commitOffsets(); // Mark as handled in Kafka.

              return;
            }

            // Mark event as 'processing' using atomic check-and-set.
            // If it returns false, it means someone else processed it between our initial check and now.
            const created = await consumerIdempotency.createEvent(idempotencyKey, {
              topic: decodedMessage.topic,
              next_topic: '',
              next_schema_name: '',
              input: JSON.stringify(decodedMessage.message.value),
              output: '',
              metadata: JSON.stringify(metadata),
            });

            if (!created) {
              consumerLogger.warn(`Event with idempotency key ${idempotencyKey} was already processed by another instance, skipping...`);
              await commitOffsets();
              return;
            }

            // Execute the business logic.
            consumerLogger.info('Processing message...');

            const response = await this.consumerService.processMessage(
              { ...messageContext, logger: consumerLogger, dataStreaming: this },
              { topic: decodedMessage.topic, partition: decodedMessage.partition, payload: decodedMessage.message.value, metadata: metadata },
            );

            // Mark event as 'processed' and store the result (output).
            // This enables the replay capability in the 'alreadyProcessed' block above.
            await consumerIdempotency.markEventAsProcessed(idempotencyKey, {
              topic: decodedMessage.topic,
              next_topic: response.topic || '',
              next_schema_name: response.schemaName || '',
              input: JSON.stringify(decodedMessage.message.value),
              output: response.payload ? JSON.stringify(response.payload) : '',
              metadata: JSON.stringify(metadata),
            });

            // If the processing logic returned a follow-up message, publish it.
            // WHY: We check for payload != null to allow empty objects {} or arrays []
            // while still blocking null/undefined.
            if (response.topic && response.schemaName && response.payload != null) {
              messageContext.logger.info(`Publishing message to topic ${response.topic} with schema ${response.schemaName}`);

              await this.publish({
                topic: response.topic,
                schemaName: response.schemaName,
                payload: response.payload,
                // Propagate identity and tracing context to the next service.
                metadata: {
                  ...(response.metadata as Record<string, string>),
                  user_id: metadata.user_id,
                  idempotency_key: metadata.idempotency_key,
                  previous_topic: this.consumerService.topic,
                  previous_schema_name: this.consumerService.schema,
                },
              });

              consumerLogger.info(`Message to topic ${response.topic} with schema ${response.schemaName} sent successfully`);
            } else {
              consumerLogger.info('No response given or missing propagation fields');
            }

            await commitOffsets(); // Commit offset only after full success.
          } catch (error) {
            // Mark the event as failed in the audit log before moving to DLQ.
            await consumerIdempotency.markEventAsFailed(idempotencyKey, (error as Error).message);

            // Dead Letter Queue (DLQ) Strategy.
            // If processing fails, we offload the message to a DLQ for manual inspection.
            // This prevents blocking the partition indefinitely.
            await this.publish({
              topic: config.data.kafka.deadLetterTopic,
              schemaName: config.data.kafka.deadLetterSchemaName,
              payload: {
                topic: decodedMessage.topic,
                schemaName: this.consumerService.schema,
                partition: String(decodedMessage.partition), // Convert to string for Avro compatibility.
                offset: decodedMessage.message.offset,
                payload: JSON.stringify(decodedMessage.message.value), // Serialize original payload.
                metadata: JSON.stringify(metadata),
                error: (error as Error).message,
                error_stack: (error as Error).stack || '',
              },
              metadata: {
                user_id: metadata.user_id as string, // Preserve user context in DLQ.
                idempotency_key: (metadata.idempotency_key as string) || '',
                retries: metadata.retries ? String(Number(metadata.retries) + 1) : '1', // Increment retry count.
              },
            });

            await commitOffsets(); // Commit offset since we successfully moved it to DLQ.
          }

          //
          // End of message processing
          //

          consumerLogger.info('Message processed successfully');
        } catch (error) {
          // Catch-all for catastrophic infrastructure failures (e.g. Logging failed, DLQ failed).
          messageContext.logger.error(error, 'Error processing message');

          const errorID = captureException(error, {
            transactionName: `Kafka Consumer Error: ${topic.toString()}`,
            tags: {
              kafka_topic: topic.toString(),
            },
            contexts: {
              'Execution Details': {
                whatsHappening:
                  'The Kafka consumer caught a catastrophic error at the infrastructure level. This typically happens when message processing fails, and the subsequent attempt to send it to the Dead Letter Queue (DLQ) or commit the offset also fails.',
                expectedOutcome:
                  'The Kafka consumer should have successfully processed the topic message via the injected domain handler, or, if the payload was invalid, successfully routed the bad message to the dead-letter topic and cleanly committed the offset to prevent infinite loop reprocessing.',
                possibleCauses:
                  '1. The Kafkajs client disconnected forcefully. 2. The Dead Letter Queue (DLQ) topic is unavailable or write-protected. 3. The Schema Registry failed to encode the dead letter message. 4. Offset committing to the broker timed out.',
              },
            },
            extra: {
              groupId: this.groupId,
              clientId: config.core.service.name,
            },
          });

          const errorLogger = (messageContext as any).consumerLogger || messageContext.logger;
          errorLogger.error({ error_id: errorID }, 'Error sent to error reporter');

          // CRITICAL: Framework-level loop protection.
          // If we are already in the dead-letter topic and we failed catastrophically,
          // we MUST NOT attempt to publish to DLQ again as it would cause an infinite loop.
          // We commit the offset and let the Sentry error be the signal for manual intervention.
          if (topic.toString() === config.data.kafka.deadLetterTopic || topic.toString().endsWith(`-${config.data.kafka.deadLetterTopic}`)) {
            errorLogger.fatal('Catastrophic failure in DLQ processor. Committing offset to prevent infinite loop.');
            await commitOffsets();
            return;
          }

          // Note: We do NOT commit here for standard topics.
          // This will cause a Kafka redelivery, which is correct for infrastructure failures.
        }
      },
    });

    this.context.logger.info(`Waiting for messages at topic ${topic}...`);
  }
}

/**
 * Factory to create a standalone Publisher instance.
 * Used for services that only emit events (e.g., REST API).
 */
export const createPublisher = async (context: Context): Promise<KafkaConsumer> => {
  const topics = { topics: [] };
  const groupId = ''; // Publishers don't need a consumer group.

  const consumer = new KafkaConsumer(context, topics, groupId);

  await consumer.connectPublisher();

  return consumer;
};

/**
 * Factory to create a Consumer instance.
 * Dynamically loads the specific Consumer Service logic based on configuration.
 */
export const createConsumer = async (context: Context): Promise<KafkaConsumer> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading consumer...');

  // Dynamic import of the consumer implementation.
  const ConsumerService = await import(path.join(process.cwd(), servicePath));
  const consumerService = new ConsumerService.default();

  context.logger.info(`Consumer ${consumerService.constructor.name} loaded successfully`);

  // Convention-based topic and group naming.
  const topic = `${config.core.namespace}-${consumerService.topic}`;
  const topics = { topics: [topic] };
  const groupId = `${topic}-group`;

  // Initialize dependencies.
  const deps = createDependencies(context);

  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  await context.database?.connect(); // Connect to primary DB.

  // Connect to Redis/Dragonfly for Idempotency/Audit.
  const memoryDatabase = createMemoryDatabase(context, config.data.redis.audit);

  await memoryDatabase.connect();

  const pubSub = createPubSub(context);

  context = { ...context, memoryDatabase, pubSub };

  const consumer = new KafkaConsumer(context, topics, groupId);

  context.logger.info('Setting consumer service...');

  consumer.setConsumerService(consumerService);

  context.logger.info('Consumer service defined');

  const schemas = consumerService.useSchemas;
  const primarySchema = consumerService.schema;

  // Pre-register schemas including the consumer's primary schema and the DLQ schema.
  await consumer.registerSchemas([...schemas, primarySchema, config.data.kafka.deadLetterSchemaName]);

  // Graceful shutdown handler to ensure clean disconnects.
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
