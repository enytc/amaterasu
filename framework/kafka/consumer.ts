// Application imports
import config from '@config/configuration'; // Global configuration for Kafka brokers, Registry URL, and service identifiers.
import { captureException, flushErrors } from '@framework/dependencies/error-reporter'; // Sentry integration for real-time error tracking and flush logic.
import { createMemoryDatabase } from '@framework/dependencies/memory'; // Redis factory for state management (used for idempotency).
import { createPubSub } from '@framework/dependencies/pubsub'; // PubSub factory for internal application event broadcasting.
import { createConsumerIdempotency } from '@framework/helpers/consumer-idempotency'; // Core deduplication helper to ensure Exactly-Once semantics.
import { formatToServicePath } from '@framework/helpers/format-service-name'; // Helper to map domain service names to internal directory structures.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Security: Masks sensitive fields in Kafka payloads before they reach logs.
import { ConsumerPublish, IConsumer, IKafkaConsumer } from '@framework/interfaces/consumer'; // Interface contracts for unified consumer/publisher behavior.
import { Context } from '@framework/interfaces/context'; // Interface for the request-scoped dependency container.
import { avdlToAVSCAsync, SchemaRegistry, SchemaType } from '@kafkajs/confluent-schema-registry'; // Avro serialization and Confluent Registry integration.
import { createDependencies } from '@shared/dependencies'; // Loader for shared system dependencies.
import { CompressionTypes, Consumer, ConsumerSubscribeTopics, EachMessagePayload, Kafka, logCreator, LogEntry, logLevel, Producer } from 'kafkajs'; // High-performance Kafka client for Node.js.

// Module imports
import path from 'path'; // Utility for resolving file system paths.
import { ConnectionOptions } from 'tls'; // Type definitions for secure TLS handshakes.

/**
 * KafkaConsumer Class
 *
 * Implements a production-hardened wrapper for the KafkaJS client, providing unified messaging capabilities.
 *
 * HOW IT WORKS:
 * 1. Orchestrates both Producer and Consumer lifecycles within a single manager.
 * 2. Integrates with Confluent Schema Registry for robust Avro serialization.
 * 3. Pipes Kafka internal logs into the centralized application Pino logger.
 * 4. Implements exactly-once publishing (Idempotence) and at-least-once consumption.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Reliability:** Standardizes connection retry strategies and TLS configurations across all services.
 * 2. **Scalability:** Uses GZIP compression and pipeline parallelism (exactly-once) to maximize throughput.
 * 3. **Observability:** Custom LogCreators ensure that infrastructure-level backpressure or connection issues are visible in the global log stream.
 */
export class KafkaConsumer implements IKafkaConsumer {
  private readonly context: Context; // The framework-level DI context.
  private readonly kafka: Kafka; // The low-level KafkaJS client instance.
  private consumer!: Consumer; // The active Consumer instance.
  private producer!: Producer; // The active Producer instance.
  private consumerService!: IConsumer; // The domain-specific processing logic.
  private readonly topics: ConsumerSubscribeTopics; // List of topics to monitor.
  private readonly groupId: string; // The consumer group for partition balancing.
  private readonly schemaIds: Map<string, number>; // Local cache to avoid excessive Registry HTTP lookups.
  private readonly schemaRegistry: SchemaRegistry; // Client for the Avro Registry.
  private isConnected = false; // Internal health flag for the producer connection.

  /**
   * Initializes the KafkaConsumer with network, security, and logging defaults.
   */
  constructor(context: Context, topics: ConsumerSubscribeTopics, groupId: string) {
    this.context = context;
    this.topics = topics;
    this.groupId = groupId;
    this.schemaIds = new Map();

    // WHY: Centralized Registry ensures all microservices use the same data contracts.
    this.schemaRegistry = new SchemaRegistry({ host: config.data.kafka.schemaRegistryUrl });

    /**
     * toPinoLevel
     * WHY: KafkaJS uses numeric log levels; we map them to string-based Pino levels for unified logging.
     */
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

    /**
     * PinoLogCreator
     * HOW: Intercepts KafkaJS internal log events and routes them through the application logger.
     */
    const PinoLogCreator: logCreator = (_level) => {
      return ({ namespace, level, label, log }: LogEntry) => {
        const { message, ...extra } = log;
        context.logger[toPinoLevel(level)](
          {
            namespace, // WHY: Identifies which Kafka component (Consumer, Producer, Admin) emitted the log.
            label,
            ...extra,
          },
          message,
        );
      };
    };

    /**
     * TLS/SSL Profile
     * WHY: Essential for connecting to managed Kafka clusters (e.g., Aiven, Confluent Cloud).
     */
    let sslOptions: ConnectionOptions | undefined;

    if (config.data.kafka.caCert && config.data.kafka.accessCert && config.data.kafka.accessKey) {
      sslOptions = {
        rejectUnauthorized: true, // WHY: Strict verification to prevent MitM attacks.
        ca: [config.data.kafka.caCert],
        cert: config.data.kafka.accessCert,
        key: config.data.kafka.accessKey,
      };
    }

    /**
     * KafkaJS Client Instantiation
     *
     * HOW: Configured with aggressive retries and production-grade timeouts.
     */
    this.kafka = new Kafka({
      clientId: config.core.service.name,
      brokers: [config.data.kafka.url],
      ssl: sslOptions,
      logLevel: logLevel.ERROR, // WHY: High-throughput environments generate excessive logs; we only care about failures.
      logCreator: PinoLogCreator,
      requestTimeout: config.data.kafka.requestTimeout,
      connectionTimeout: config.data.kafka.connectionTimeout,
      enforceRequestTimeout: config.data.kafka.enforceRequestTimeout,
      retry: {
        initialRetryTime: 300,
        retries: 10, // WHY: Standard retry limit before giving up on broker connectivity.
      },
    });
  }

  /**
   * Registers the business logic handler (Consumer Service) for this Kafka instance.
   * WHY: Separation of concerns: the core engine handles the protocol while the service handles the logic.
   */
  public setConsumerService(service: IConsumer): void {
    this.consumerService = service;
  }

  /**
   * connectConsumer
   *
   * Establishes a persistent connection to the Kafka cluster as a Consumer group.
   *
   * HOW IT WORKS:
   * 1. Initializes the Consumer with specific group IDs and isolation levels.
   * 2. Configures aggressive session and rebalance timeouts for network stability.
   * 3. Sets infinite retries for connection issues to ensure autonomous recovery.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Data Integrity:** Used 'readUncommitted: false' (read_committed) to avoid processing messages from aborted transactions.
   * 2. **Availability:** Infinite retries are critical in distributed systems where brokers might roll over or network partitions might occur.
   */
  public async connectConsumer(): Promise<void> {
    this.context.logger.info('Consumer connecting to broker...');

    this.consumer = this.kafka.consumer({
      groupId: this.groupId,
      allowAutoTopicCreation: config.core.environment.isDev ? true : false, // WHY: Safety: Disable in Prod to prevent ghost topics.
      maxInFlightRequests: 5,
      sessionTimeout: 60000,
      rebalanceTimeout: 120000,
      retry: {
        retries: Number.MAX_SAFE_INTEGER, // WHY: Ensure the service eventually recovers without manual reboot.
      },
      readUncommitted: false,
      heartbeatInterval: 6000,
    });

    await this.consumer.connect();

    this.context.logger.info('Consumer connected successfully');
  }

  /**
   * disconnectConsumer
   * WHYIT WAS IMPLEMENTED THIS WAY: Cleanly leaving the consumer group allows Kafka to rebalance immediately, reducing downtime for other instances.
   */
  public async disconnectConsumer(): Promise<void> {
    if (this.consumer) {
      await this.consumer.disconnect();

      this.context.logger.info('Consumer broker connection closed');
    }
  }

  /**
   * connectPublisher
   *
   * Establishes the connection for the Producer with Exactly-Once semantics.
   *
   * HOW IT WORKS:
   * 1. Enables 'idempotent' production to prevent duplicate messages during retries.
   * 2. Listens for connection events to manage the internal 'isConnected' status.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Message Quality:** Idempotency is mandatory in high-reliability financial systems to avoid double-processing events.
   * 2. **Performance:** KafkaJS with idempotency allows multiple in-flight requests (up to 5) while maintaining ordering, significantly boosting throughput over serial producers.
   */
  public async connectPublisher(): Promise<void> {
    this.context.logger.info('Publisher connecting to broker...');

    this.producer = this.kafka.producer({
      idempotent: true, // WHY: Guarantees EoS (Exactly-Once Semantics) at the producer layer.
      allowAutoTopicCreation: config.core.environment.isDev ? true : false,
      retry: {
        retries: Number.MAX_SAFE_INTEGER,
      },
    });

    // Track connection state for readiness checks.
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
   * disconnectPublisher
   * WHY: Prevents resource leaks and ensures the broker clears the producer session promptly.
   */
  public async disconnectPublisher(): Promise<void> {
    if (this.producer) {
      await this.producer.disconnect();

      this.isConnected = false;

      this.context.logger.info('Publisher broker connection closed');
    }
  }

  /**
   * registerSchemas
   *
   * Compiles and registers Avro schemas with the centralized Schema Registry.
   *
   * HOW IT WORKS:
   * 1. Resolves .avdl (IDL) files from the local file system.
   * 2. Compiles AVDL into standard AVSC JSON format asynchronously.
   * 3. Sends the compiled schema to the Registry and receives a globally unique Integer ID.
   * 4. Caches these IDs locally to avoid network RTT during event publishing.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Developer Experience:** Using .avdl (IDL) is much cleaner and less error-prone than writing raw .avsc JSON.
   * 2. **Performance:** Cached IDs allow us to skip Registry lookups during high-volume traffic bursts.
   */
  public async registerSchemas(schemaPaths: Array<string>): Promise<void> {
    for (const schemaPath of schemaPaths) {
      this.context.logger.debug({ schemaName: schemaPath }, 'Started registering schema...');

      const formattedSchemaPath = formatToServicePath(schemaPath);
      const fullPath = path.join(process.cwd(), formattedSchemaPath + '.avdl');
      const schema = await avdlToAVSCAsync(fullPath);

      const registration = await this.schemaRegistry.register({
        type: SchemaType.AVRO,
        schema: JSON.stringify(schema),
      });

      this.schemaIds.set(schemaPath, registration.id);

      this.context.logger.info({ schemaName: schemaPath, id: registration.id }, 'Finished registering schema successfully');
    }
  }

  /**
   * publish
   *
   * Orchestrates the serialization and transmission of messages to Kafka.
   *
   * HOW IT WORKS:
   * 1. Fetches the required Schema ID from the local cache.
   * 2. Encodes the payload into a Confluent-compatible Avro binary buffer.
   * 3. Sanitizes headers (values must be strings or Buffers).
   * 4. Namespaces the target topic to prevent collisions between environments (e.g., 'trading-user-created').
   * 5. Sends the message with GZIP compression.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Type Safety:** Avro serialization guarantees that the consumer will always receive data matching the agreed contract.
   * 2. **Network Efficiency:** GZIP compression significantly reduces the bandwidth footprint of JSON-heavy payloads.
   * 3. **Observability:** Namespacing topics allows multiple logical environments (Dev, Staging) to coexist on the same physical cluster.
   */
  public async publish(args: ConsumerPublish): Promise<void> {
    const schemaId = this.schemaIds.get(args.schemaName);

    if (!schemaId) {
      this.context.logger.error({ schemaName: args.schemaName, registeredSchemas: Array.from(this.schemaIds.keys()) }, 'Schema lookup failed');
      throw new Error(`Schema ${args.schemaName} not registered`);
    }

    // WHY: Avro serialization ensures high-speed, compact binary transport.
    const encodedMessage = await this.schemaRegistry.encode(schemaId, args.payload);

    // HOW: Normalize headers into strings to satisfy the KafkaJS protocol.
    const headers: Record<string, string> = {};
    if (args.metadata) {
      for (const [key, value] of Object.entries(args.metadata)) {
        headers[key] = String(value);
      }
    }

    /**
     * Topic Namespacing
     * WHY: Prevents cross-contamination between different deployments sharing the same Kafka brokers.
     */
    const namespacedTopic = args.topic.startsWith(`${config.core.namespace}-`) ? args.topic : `${config.core.namespace}-${args.topic}`;

    await this.producer.send({
      topic: namespacedTopic,
      compression: CompressionTypes.GZIP,
      messages: [{ value: encodedMessage, headers }],
    });
  }

  /**
   * isHealthy
   * WHY: used by readiness probes to check if the producer is actively connected to the cluster.
   */
  public async isHealthy(): Promise<boolean> {
    return this.isConnected;
  }

  /**
   * run
   *
   * The primary execution loop for the Kafka consumer.
   *
   * HOW IT WORKS:
   * 1. Subscribes to the configured topic.
   * 2. Starts a sequential 'eachMessage' loop.
   * 3. For every message:
   *    - Creates a child context for traceability.
   *    - Decodes the Avro payload.
   *    - Extracts and validates metadata (User ID, Idempotency Key).
   *    - Checks against the Redis-based idempotency store.
   *    - Executes business logic via the 'consumerService'.
   *    - Optionally propagates a follow-up event.
   *    - Commits offsets ONLY after full success or successful DLQ handoff.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **At-Least-Once Semantic:** Manual offset committing ensures no message is lost during crashes.
   * 2. **Deduplication:** The distributed idempotency check prevents side-effect duplication (e.g., charging a customer twice).
   * 3. **Fault Tolerance:** Automated DLQ routing prevents toxic messages from poison-pilling the entire consumer partition.
   */
  public async run(): Promise<void> {
    const topic = this.topics.topics[0];

    // WHY: The consumer needs a producer connection to send DLQ messages or propagate events.
    await this.connectPublisher();

    this.context.logger.info(`Subscribing to topic: ${topic}...`);

    await this.consumer.subscribe({ ...this.topics, fromBeginning: true });

    this.context.logger.info(`Subscribed to topic: ${topic}`);

    this.context.logger.info('Starting consumer loop...');

    await this.consumer.run({
      eachMessage: async (payload: EachMessagePayload) => {
        /**
         * Context Isolation
         * HOW: creates a child logger with bound metadata to simplify log searching in ELK/Datadog.
         */
        const messageContext: Context = {
          ...this.context,
          logger: this.context.logger.child({
            consumer_name: this.consumerService.constructor.name,
            consumer_topic: payload.topic,
            consumer_partition: payload.partition,
          }),
        };

        /**
         * commitOffsets
         * WHY: Manual offset management is safer than auto-commit for high-value transactions.
         */
        const commitOffsets = async () => {
          await this.consumer.commitOffsets([
            {
              topic: payload.topic,
              partition: payload.partition,
              offset: (Number(payload.message.offset) + 1).toString(),
            },
          ]);
        };

        this.context.logger.info('New Kafka message received');

        try {
          // Guard: Reject messages with null values.
          if (!payload.message.value) {
            messageContext.logger.error('Message value is null, skipping.');
            await commitOffsets();
            return;
          }

          /**
           * Metadata Extraction
           * WHY: all headers are treated as strings to avoid implicit type casting issues in KafkaJS.
           */
          const metadata: Record<string, string> = {};

          if (payload.message.headers) {
            for (const key of Object.keys(payload.message.headers)) {
              const headerValue = payload.message.headers[key];
              if (headerValue) {
                metadata[key] = headerValue.toString();
              }
            }
          }

          /**
           * AVRO DECODING
           * HOW: Uses the Schema Registry to dynamically decode the binary buffer into a JSON object.
           */
          const decodedMessage = {
            ...payload,
            message: {
              ...payload.message,
              value: await this.schemaRegistry.decode(payload.message.value),
            },
          };

          this.context.logger.debug({ payload: maskData(decodedMessage.message.value) }, 'Decoded message payload');
          this.context.logger.debug({ metadata: maskData(metadata) }, 'Extracted metadata');

          // I18n Context: Propagate locale for error messages/notifications.
          if (metadata.accept_language) {
            this.context.i18n?.setLocale(metadata.accept_language);
          }

          // Identity Guard: All Events must be attributable to a user.
          if (!metadata.user_id) {
            messageContext.logger.error('UserId is missing in metadata; rejecting message.');
            await commitOffsets();
            return;
          }

          // Idempotency Guard: Prevents re-processing of already handled events.
          if (!metadata.idempotency_key) {
            messageContext.logger.error('Idempotency key is missing in metadata; rejecting message.');
            await commitOffsets();
            return;
          }

          // Infrastructure Guard: Redis must be available for the audit trail.
          if (!messageContext.memoryDatabase) {
            messageContext.logger.error('Memory database (audit) is not initialized; stalling processor.');
            return; // WHY: Stalling is safer than skipping if the audit store is down.
          }

          // Initialize Deduplication Helper.
          const consumerIdempotency = createConsumerIdempotency(messageContext.memoryDatabase);

          /**
           * Unique Step Identifier
           * WHY: Including 'retries' ensures that DLQ-replayed events are treated as new steps.
           */
          const idempotencyKey = `${decodedMessage.topic}-${metadata.idempotency_key}-${metadata.retries || '0'}`;

          const consumerLogger = messageContext.logger.child({ consumer_idempotency_key: idempotencyKey });
          (messageContext as Record<string, any>).consumerLogger = consumerLogger;

          try {
            /**
             * STEP 1: Check Event Status
             * WHY: If the offset was committed but the consumer crashed before completion, we avoid duplication.
             */
            const alreadyProcessed = await consumerIdempotency.checkEventStatus(idempotencyKey, 'processed');

            if (alreadyProcessed) {
              messageContext.logger.warn(`Idempotency match: key ${idempotencyKey} already handled. Reproducing side-effects...`);

              // REPLAY CAPABILITY: Re-propagate the downstream event if it was originally generated.
              const eventData = await consumerIdempotency.getEventData(idempotencyKey);

              if (eventData?.next_topic && eventData?.next_schema_name && eventData.output) {
                try {
                  await this.publish({
                    topic: eventData.next_topic,
                    schemaName: eventData.next_schema_name,
                    payload: JSON.parse(eventData.output),
                    metadata: {
                      ...JSON.parse(eventData.metadata || '{}'),
                      user_id: metadata.user_id,
                      idempotency_key: metadata.idempotency_key,
                    },
                  });
                  consumerLogger.info('Side-effect re-propagated successfully.');
                } catch (publishError) {
                  consumerLogger.error(publishError, 'Failed to re-propagate event during idempotency replay.');
                  throw publishError;
                }
              }

              await commitOffsets();
              return;
            }

            /**
             * STEP 2: Mark as Processing
             * HOW: Uses atomic Set-if-Not-Exists to ensure only one instance handles this key.
             */
            const created = await consumerIdempotency.createEvent(idempotencyKey, {
              topic: decodedMessage.topic,
              next_topic: '',
              next_schema_name: '',
              input: JSON.stringify(decodedMessage.message.value),
              output: '',
              metadata: JSON.stringify(metadata),
            });

            if (!created) {
              consumerLogger.warn(`Race condition: key ${idempotencyKey} already being processed elsewhere.`);
              await commitOffsets();
              return;
            }

            /**
             * STEP 3: Execute Business Logic
             */
            consumerLogger.info('Handing over to domain processor...');

            const response = await this.consumerService.processMessage(
              { ...messageContext, logger: consumerLogger, dataStreaming: this },
              { topic: decodedMessage.topic, partition: decodedMessage.partition, payload: decodedMessage.message.value, metadata: metadata },
            );

            /**
             * STEP 4: Persist Result
             * WHY: Storing the output allows for consistent replays during networking failures.
             */
            await consumerIdempotency.markEventAsProcessed(idempotencyKey, {
              topic: decodedMessage.topic,
              next_topic: response.topic || '',
              next_schema_name: response.schemaName || '',
              input: JSON.stringify(decodedMessage.message.value),
              output: response.payload ? JSON.stringify(response.payload) : '',
              metadata: JSON.stringify(metadata),
            });

            /**
             * STEP 5: Event Chaining (Propagation)
             */
            if (response.topic && response.schemaName && response.payload != null) {
              messageContext.logger.info(`Propagating event to topic ${response.topic}...`);

              await this.publish({
                topic: response.topic,
                schemaName: response.schemaName,
                payload: response.payload,
                metadata: {
                  ...(response.metadata as Record<string, string>),
                  user_id: metadata.user_id,
                  idempotency_key: metadata.idempotency_key,
                  previous_topic: this.consumerService.topic,
                  previous_schema_name: this.consumerService.schema,
                },
              });
            }

            await commitOffsets();
          } catch (error) {
            // Audit Log: Mark step as failed.
            await consumerIdempotency.markEventAsFailed(idempotencyKey, (error as Error).message);

            /**
             * DEAD LETTER QUEUE (DLQ) Routing
             * WHY: Prevent a single bad message from blocking the entire partition for all other users.
             */
            await this.publish({
              topic: config.data.kafka.deadLetterTopic,
              schemaName: config.data.kafka.deadLetterSchemaName,
              payload: {
                topic: decodedMessage.topic,
                schemaName: this.consumerService.schema,
                partition: String(decodedMessage.partition),
                offset: decodedMessage.message.offset,
                payload: JSON.stringify(decodedMessage.message.value),
                metadata: JSON.stringify(metadata),
                error: (error as Error).message,
                error_stack: (error as Error).stack || '',
              },
              metadata: {
                user_id: metadata.user_id,
                idempotency_key: metadata.idempotency_key || '',
                retries: metadata.retries ? String(Number(metadata.retries) + 1) : '1',
              },
            });

            await commitOffsets();
          }

          consumerLogger.info('Sequence successfully completed.');
        } catch (error) {
          /**
           * CATASTROPHIC FAILURE HANDLING
           * WHY: if we can't even send to DLQ, the system is in an unstable state.
           * HOW: We report to Sentry and re-throw to trigger Kafka redelivery, UNLESS we are already in DLQ.
           */
          messageContext.logger.error(error, 'Catastrophic failure in Kafka infrastructure.');

          const errorID = captureException(error, {
            transactionName: `Kafka Infra Failure: ${topic}`,
            tags: { kafka_topic: topic.toString() },
            contexts: {
              'Critical Failure': {
                whatsHappening: 'Catastrophic failure at the infrastructure level during message processing or DLQ handoff.',
                possibleCauses: '1. Kafka connection lost. 2. Registry timeout. 3. Redis connectivity failure.',
              },
            },
            extra: { groupId: this.groupId, clientId: config.core.service.name },
          });

          const errorLogger = (messageContext as Record<string, any>).consumerLogger || messageContext.logger;
          errorLogger.error({ error_id: errorID }, 'Failure context reported to Sentry.');

          /**
           * Loop Protection
           * WHY: If the DLQ processor itself fails, we must commit to prevent an infinite recursive loop.
           */
          if (topic.toString() === config.data.kafka.deadLetterTopic || topic.toString().endsWith(`-${config.data.kafka.deadLetterTopic}`)) {
            errorLogger.fatal('Recursive DLQ Failure. Force-committing offset to break loop.');
            await commitOffsets();
            return;
          }

          throw error; // Trigger standard Kafka redelivery.
        }
      },
    });

    this.context.logger.info(`Consumer loop active for topic ${topic}.`);
  }
}

/**
 * createPublisher
 *
 * Special-purpose factory for services that only need to emit events (e.g., REST Gateways).
 *
 * HOW IT WORKS:
 * 1. Initializes a KafkaConsumer in 'Publisher-only' mode.
 * 2. Skips group ID and topic subscription requirements.
 * 3. Establishes the network connection to the configured Kafka cluster.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Resource Efficiency:** Avoids the overhead of starting a consumer group and partition listeners for purely outbound services.
 */
export const createPublisher = async (context: Context): Promise<KafkaConsumer> => {
  const topics = { topics: [] }; // WHY: Publishers don't require an ingress topic list.
  const groupId = ''; // Publishers don't need to join a group.

  const consumer = new KafkaConsumer(context, topics, groupId);

  await consumer.connectPublisher();

  return consumer;
};

/**
 * createConsumer
 *
 * The standard factory used by all Amaterasu Domain Consumers.
 * Orchestrates implementation loading, state-store connections, and schema registration.
 *
 * HOW IT WORKS:
 * 1. Reflectively imports the specific consumer handler based on 'SERVICE_NAME'.
 * 2. Loads shared framework dependencies (DBs, Sentry, etc.).
 * 3. Initializes the 'audit' Redis database for distributed idempotency/deduplication.
 * 4. Pre-registers all required Avro schemas (including DLQ schemas).
 * 5. Registers OS signal handlers for graceful, zero-lost-event shutdowns.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Coordinated Startup:** Ensures that the state store (Redis) and DB are ready BEFORE Kafka begins delivering messages.
 * 2. **Registry Priming:** Pre-registering schemas prevents runtime 'Schema Not Found' errors during the critical handling loop.
 * 3. **Observability:** Centralizes the wiring of audit trails and i18n contexts.
 */
export const createConsumer = async (context: Context): Promise<KafkaConsumer> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading consumer handler implementation...');

  // Reflective Loading: enables one-size-fits-all framework orchestration.
  const ConsumerService = await import(path.join(process.cwd(), servicePath));
  const consumerService = new ConsumerService.default();

  context.logger.info(`Consumer ${consumerService.constructor.name} loaded successfully`);

  // Topic Namespacing: ensures topic isolation per gateway environment.
  const topic = `${config.core.namespace}-${consumerService.topic}`;
  const topics = { topics: [topic] };
  const groupId = `${topic}-group`;

  // 1. Initialize shared dependencies via DI.
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Connect to the primary transactional database.
  await context.database?.connect();

  /**
   * IDEMPOTENCY STORE
   * WHY: 'audit' Redis is mandatory for Exactly-Once consumption semantics.
   */
  const memoryDatabase = createMemoryDatabase(context, (config.data.redis as any).audit);
  await memoryDatabase.connect();

  const pubSub = createPubSub(context);

  context = { ...context, memoryDatabase, pubSub };

  const consumer = new KafkaConsumer(context, topics, groupId);

  context.logger.info('Wiring consumer business logic...');
  consumer.setConsumerService(consumerService);

  const schemas = consumerService.useSchemas;
  const primarySchema = consumerService.schema;

  /**
   * SCHEMA REGISTRY PRIMING
   * WHY: Pre-loading schemas reduces the latency of the first processed message.
   */
  await consumer.registerSchemas([...schemas, primarySchema, config.data.kafka.deadLetterSchemaName]);

  /**
   * GRACEFUL SHUTDOWN Orchestration
   * HOW: Ensures all pending offsets are committed and broker connections are flushed.
   */
  const gracefulShutdown = async () => {
    context.logger.info('Shutting down Kafka consumer gracefully...');

    try {
      await consumer.disconnectConsumer();
      await consumer.disconnectPublisher();
      await memoryDatabase.disconnect();
      await deps.close();
      await flushErrors();

      context.logger.info('Kafka consumer successfully disconnected.');
    } catch (error) {
      context.logger.error(error, 'Crash during Kafka consumer shutdown');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return consumer;
};
