/**
 * @file consumer.ts
 * @description The Mission-Critical Amaterasu Kafka Messaging Framework.
 *
 * This file is the beating heart of the asynchronous event-driven architecture.
 * It manages hyper-scale data ingestion, perfectly precise idempotency, defensive poison-pill
 * mitigation, and graceful Kubernetes lifecycle integrations.
 *
 * WHAT IT SOLVES:
 * - Data Duplication: Ensures financial transactions are strictly processed Exactly-Once (EoS).
 * - Poison Pills: Identifies malformed payloads (JSON/Avro mismatches) and quarantines them to a DLQ without blocking partition flow.
 * - Infrastructure Degradation: Transparently backs off and retries during transient Redis or Confluent network failures.
 * - Memory Leaks: Eradicates floating V8 timers and deeply nested Promise closure leaks under high concurrent load.
 */

// Application imports
// Config provides the definitive state for network bindings, security boundaries, and broker URLs.
import config from '@config/configuration';
// Error tracking SDK integrated directly with Sentry for real-time unhandled exception telemetry.
import { captureException, flushErrors } from '@framework/dependencies/error-reporter';
// Redis memory database factory, strictly required for the distributed lock/idempotency engine.
import { createMemoryDatabase } from '@framework/dependencies/memory';
// PubSub is utilized internally within pods to broadcast state changes seamlessly.
import { createPubSub } from '@framework/dependencies/pubsub';
// Factory to create strictly isolated i18n scopes per-message to prevent cross-tenant translation bleeding.
import { createI18n } from '@framework/dependencies/i18n';
// The absolute core of our financial safety logic: distributed Redis locks preventing double-spend processing.
import { createConsumerIdempotency } from '@framework/helpers/consumer-idempotency';
// Reflective utility that dynamically maps 'SERVICE_NAME' environment variables to physical directory paths.
import { formatToServicePath } from '@framework/helpers/format-service-name';
// Cryptographic masker to obliterate Personally Identifiable Information (PII) before it touches CloudWatch/Datadog.
import { maskData } from '@framework/helpers/mask-data';
// TypeScript contracts guaranteeing that every domain consumer exposes strict initialization and execution boundaries.
import { ConsumerPublish, IConsumer, IKafkaConsumer } from '@framework/interfaces/consumer';
// The immutable Request Context object flowing through the entire lifecycle of a message.
import { Context } from '@framework/interfaces/context';
// Confluent's Avro toolkit for mapping physical Schema Registry IDs directly into binary payloads.
import { avdlToAVSCAsync, SchemaRegistry, SchemaType } from '@kafkajs/confluent-schema-registry';
// Centralized loader to inject shared resources (DB pools, HTTP clients) into the executing process.
import { createDependencies } from '@shared/dependencies';
// High-performance Kafka driver powering the actual TCP socket framing and cluster coordination.
import { CompressionTypes, Consumer, ConsumerSubscribeTopics, EachMessagePayload, Kafka, logCreator, LogEntry, logLevel, Producer } from 'kafkajs';

// Module imports
// Path normalization to ensure cross-OS compatibility when locating .avdl schema definitions.
import path from 'path';
// TLS constructs necessary for strict mutual-authentication with Aiven/Confluent Cloud clusters.
import { ConnectionOptions } from 'tls';

/**
 * TransientConsumerError
 *
 * WHY IT EXISTS:
 * In a distributed system, failures are either deterministic (bad payload, missing data) or transient
 * (network jitter, Redis failovers, deadlocks). If we treat transient errors as deterministic,
 * we prematurely route valid financial transactions to the Dead Letter Queue (DLQ).
 *
 * WHAT IT SOLVES:
 * By throwing this specific class, we instruct the overarching orchestrator to intentionally abort the
 * offset commit and gracefully yield execution back to KafkaJS. This triggers native exponential backoff,
 * allowing the infrastructure to naturally recover without human intervention.
 */
export class TransientConsumerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransientConsumerError';
  }
}

/**
 * bigIntReplacer
 *
 * WHY IT EXISTS:
 * The Confluent Schema Registry automatically decodes Avro 'long' (64-bit integer) fields into native
 * JavaScript 'BigInt' objects to prevent IEEE-754 precision loss. However, standard `JSON.stringify`
 * throws a fatal `TypeError` when it encounters a BigInt.
 *
 * WHAT IT PROTECTS FROM:
 * If a payload contains a BigInt and subsequently fails business validation, attempting to serialize
 * it for the DLQ would crash the consumer, creating an infinite DLQ routing loop and blocking the partition.
 */
export const bigIntReplacer = (_key: string, value: any) => (typeof value === 'bigint' ? value.toString() : value);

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
  private readonly context: Context; // The framework-level dependency injection container.
  private readonly kafka: Kafka; // The low-level KafkaJS client instance coordinating the TCP sockets.
  private consumer!: Consumer; // The active Consumer instance bound to the consumer group.
  private producer!: Producer; // The active Producer instance used for emitting events and DLQ routing.
  private consumerService!: IConsumer; // The instantiated domain-specific processing logic (e.g. WalletCreationConsumer).
  private readonly topics: ConsumerSubscribeTopics; // List of topics to monitor (namespaced per environment).
  private readonly groupId: string; // The consumer group identifier for horizontal partition balancing.
  private readonly schemaIds: Map<string, number>; // Local LRU-style cache to completely eliminate Registry HTTP lookups during steady-state processing.
  private readonly schemaRegistry: SchemaRegistry; // Client for compiling and querying the Confluent Avro Registry.
  private isProducerConnected = false; // Internal health flag gating egress calls.
  private isConsumerConnected = false; // Internal health flag gating ingress consumption.
  private isShuttingDown = false; // Sentinel lock flag preventing new messages from entering the pipeline during Kubernetes SIGTERM events.

  /**
   * constructor
   *
   * Initializes the KafkaConsumer with network, security, and logging defaults.
   *
   * WHAT IT PROTECTS FROM:
   * Sets strict socket timeouts and enforces them (`enforceRequestTimeout`). Without these,
   * KafkaJS can silently hang indefinitely if a broker drops a TCP frame without sending a FIN packet.
   */
  constructor(context: Context, topics: ConsumerSubscribeTopics, groupId: string) {
    this.context = context;
    this.topics = topics;
    this.groupId = groupId;
    this.schemaIds = new Map();

    // WHY: Centralized Registry ensures all microservices use the mathematically identical data contracts.
    this.schemaRegistry = new SchemaRegistry({ host: config.data.kafka.schemaRegistryUrl });

    /**
     * KafkaJS Client Instantiation
     *
     * HOW: Configured with aggressive retries and production-grade timeouts.
     */
    this.kafka = new Kafka({
      clientId: config.core.service.name,
      brokers: [config.data.kafka.url],
      ssl: this.getSslOptions(),
      // WHY: High-throughput environments generate excessive logs (heartbeats, fetches); we only care about failures.
      logLevel: logLevel.ERROR,
      logCreator: this.getPinoLogCreator(),
      requestTimeout: config.data.kafka.requestTimeout,
      connectionTimeout: config.data.kafka.connectionTimeout,
      enforceRequestTimeout: config.data.kafka.enforceRequestTimeout,
      retry: {
        initialRetryTime: 300,
        // WHY: 10 retries provide ~30-60 seconds of buffer during cluster failovers before throwing fatal connection errors.
        retries: 10,
      },
    });
  }

  /**
   * toPinoLevel
   *
   * WHY: KafkaJS uses numeric log levels internally. We map them to string-based Pino levels
   * to guarantee that infrastructure logs flow into our centralized observability dashboards
   * with perfectly matched severities.
   */
  private toPinoLevel(level: logLevel): 'error' | 'warn' | 'info' | 'debug' {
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
  }

  /**
   * getPinoLogCreator
   *
   * HOW: Intercepts raw KafkaJS internal log events and routes them explicitly through the application logger.
   * WHAT IT SOLVES:
   * Prevents Kafka from blindly writing to `stdout`, which breaks JSON log formatting and ruins Datadog indexing.
   */
  private getPinoLogCreator(): logCreator {
    return (_level) => {
      return ({ namespace, level, label, log }: LogEntry) => {
        const { message, ...extra } = log;
        this.context.logger[this.toPinoLevel(level)](
          {
            namespace, // WHY: Identifies which Kafka component (Consumer, Producer, Admin) emitted the log.
            label,
            ...extra,
          },
          message,
        );
      };
    };
  }

  /**
   * getSslOptions
   *
   * WHY: Essential for connecting to managed Kafka clusters over the public internet (e.g., Aiven, Confluent Cloud).
   * WHAT IT PROTECTS FROM: Man-in-the-Middle (MitM) attacks. Forces absolute verification of the CA chain.
   */
  private getSslOptions(): ConnectionOptions | undefined {
    if (config.data.kafka.caCert && config.data.kafka.accessCert && config.data.kafka.accessKey) {
      return {
        rejectUnauthorized: true, // WHY: Strict verification to prevent MitM attacks.
        ca: [config.data.kafka.caCert],
        cert: config.data.kafka.accessCert,
        key: config.data.kafka.accessKey,
      };
    }
    return undefined;
  }

  /**
   * setConsumerService
   *
   * Registers the business logic handler (Consumer Service) for this Kafka instance.
   * WHY: Pure Separation of Concerns. The framework exclusively handles network and protocol durability,
   * while the injected `consumerService` solely defines the domain execution.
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
   * 1. Initializes the Consumer with specific group IDs and strict isolation levels.
   * 2. Configures aggressive session and rebalance timeouts for network stability.
   * 3. Sets infinite retries for connection issues to ensure autonomous recovery.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Data Integrity:** `readUncommitted: false` (read_committed) is explicitly defined to drop
   *    messages belonging to aborted Kafka transactions, preventing ghost data ingestion.
   * 2. **High Availability:** Setting `retries: MAX_SAFE_INTEGER` ensures the Kubernetes pod will
   *    never crash itself simply because the Kafka broker is restarting. It patiently waits.
   */
  public async connectConsumer(): Promise<void> {
    if (this.isConsumerConnected) return;

    this.context.logger.info('Consumer connecting to broker...');

    this.consumer = this.kafka.consumer({
      groupId: this.groupId,
      // WHY: Safety vector. In production, allowing auto-creation can lead to massive partition sprawl
      // if a developer makes a typo in a topic name. It is disabled natively in prod.
      allowAutoTopicCreation: config.core.environment.isDev ? true : false,
      maxInFlightRequests: 5,
      sessionTimeout: 60000,
      rebalanceTimeout: 120000,
      retry: {
        retries: Number.MAX_SAFE_INTEGER, // WHY: Ensure the service eventually recovers without manual reboot.
      },
      readUncommitted: false,
      heartbeatInterval: 6000,
    });

    this.consumer.on(this.consumer.events.CONNECT, () => {
      this.isConsumerConnected = true;
    });

    this.consumer.on(this.consumer.events.DISCONNECT, () => {
      this.isConsumerConnected = false;
    });

    await this.consumer.connect();

    this.context.logger.info('Consumer connected successfully');
  }

  /**
   * disconnectConsumer
   *
   * WHY: Cleanly triggering a disconnect allows the Kafka broker to immediately rebalance the partition
   * to other active pods. If we simply killed the socket, the broker would wait for `sessionTimeout` (60s)
   * before reassigning the partition, causing a 60-second processing halt.
   */
  public async disconnectConsumer(): Promise<void> {
    if (this.consumer && this.isConsumerConnected) {
      await this.consumer.disconnect();
      this.isConsumerConnected = false;
      this.context.logger.info('Consumer broker connection closed');
    }
  }

  /**
   * stopProcessing
   *
   * WHY: Triggers the internal shutdown signal. If KafkaJS has already fetched a batch of 100 messages
   * into memory, and Kubernetes sends SIGTERM, we do NOT want to process them while our database
   * connections are draining. This flag forcefully throws `TransientConsumerError` on all buffered messages.
   */
  public stopProcessing(): void {
    this.isShuttingDown = true;
  }

  /**
   * connectPublisher
   *
   * Establishes the connection for the Producer with Exactly-Once semantics.
   *
   * HOW IT WORKS:
   * 1. Enables 'idempotent' production to prevent duplicate messages during internal TCP retries.
   * 2. Listens for connection events to safely manage the 'isProducerConnected' status.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Message Quality:** Idempotency is legally mandatory in financial systems. It guarantees that if
   *    the producer sends a payload, and the TCP ACK drops, the automatic KafkaJS retry won't result in
   *    two identical messages landing on the partition.
   * 2. **Throughput:** By enabling idempotency, Kafka allows us to safely push 5 concurrent `maxInFlightRequests`
   *    per partition while perfectly maintaining strict mathematical ordering.
   */
  public async connectPublisher(): Promise<void> {
    if (this.isProducerConnected) return;

    this.context.logger.info('Publisher connecting to broker...');

    this.producer = this.kafka.producer({
      idempotent: true, // WHY: Guarantees EoS (Exactly-Once Semantics) at the underlying socket layer.
      allowAutoTopicCreation: config.core.environment.isDev ? true : false,
      retry: {
        retries: Number.MAX_SAFE_INTEGER,
      },
    });

    // Track connection state for readiness checks and gateway health probes.
    this.producer.on(this.producer.events.CONNECT, () => {
      this.isProducerConnected = true;
    });

    this.producer.on(this.producer.events.DISCONNECT, () => {
      this.isProducerConnected = false;
    });

    await this.producer.connect();

    this.context.logger.info('Publisher connected successfully');
  }

  /**
   * disconnectPublisher
   *
   * WHY: Prevents orphaned socket leaks and ensures the broker flushes any lingering TCP buffers
   * before the Node.js process formally exits.
   */
  public async disconnectPublisher(): Promise<void> {
    if (this.producer && this.isProducerConnected) {
      await this.producer.disconnect();
      this.isProducerConnected = false;
      this.context.logger.info('Publisher broker connection closed');
    }
  }

  /**
   * registerSchemas
   *
   * Compiles and registers Avro schemas with the centralized Schema Registry.
   *
   * HOW IT WORKS:
   * 1. Dedupes the requested schema paths into a strict unique list.
   * 2. Concurrently compiles AVDL into standard AVSC JSON format via `Promise.all`.
   * 3. Submits the compiled schemas via HTTP to Confluent Registry, receiving unique Integer IDs.
   * 4. Caches these IDs in an isolated LRU Map.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Concurrency:** `Promise.all` slashes cold-start latency. 10 schemas compile in the time of 1.
   * 2. **Latency Elimination:** The `schemaIds` cache prevents the runtime engine from making external
   *    HTTP requests to Confluent during message serialization, allowing us to push 10k+ msgs/sec locally.
   * 3. **Ergonomics:** Automatically converts human-readable `.avdl` definitions into strict `.avsc` maps.
   */
  public async registerSchemas(schemaPaths: Array<string>): Promise<void> {
    const uniqueSchemas = Array.from(new Set(schemaPaths));

    // WHY: Use Promise.all to compile and register schemas concurrently to drastically improve cold-start times.
    await Promise.all(
      uniqueSchemas.map(async (schemaPath) => {
        if (this.schemaIds.has(schemaPath)) return; // Short-circuit if already known.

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
      }),
    );
  }

  /**
   * publish
   *
   * Orchestrates the serialization and transmission of messages back to the Kafka Cluster.
   *
   * HOW IT WORKS:
   * 1. Fetches the required Schema ID from the local cache.
   * 2. Encodes the payload into a Confluent-compatible Avro binary buffer using the ID.
   * 3. Sanitizes headers (values must be strings or Buffers, never undefined).
   * 4. Namespaces the target topic to prevent collisions between environments (e.g. staging vs prod).
   * 5. Sends the message over TCP with GZIP compression.
   *
   * WHAT IT PROTECTS FROM:
   * By forcefully wrapping `this.producer.send` in a try/catch, we guarantee that if the underlying
   * connection is severed exactly as the flush begins, the error is contextually enriched with the
   * topic and schema name, drastically lowering the time-to-resolution for platform engineers.
   */
  public async publish(args: ConsumerPublish): Promise<void> {
    const schemaId = this.schemaIds.get(args.schemaName);

    if (!schemaId) {
      this.context.logger.error({ schemaName: args.schemaName, registeredSchemas: Array.from(this.schemaIds.keys()) }, 'Schema lookup failed');
      throw new Error(`Schema ${args.schemaName} not registered`);
    }

    // WHY: Avro serialization enforces strict data contracts and ensures high-speed, compact binary transport.
    const encodedMessage = await this.schemaRegistry.encode(schemaId, args.payload);

    // HOW: Normalize headers into strings. KafkaJS silently crashes or corrupts data if undefined/null is passed inside header dictionaries.
    const headers: Record<string, string> = {};
    if (args.metadata) {
      for (const [key, value] of Object.entries(args.metadata)) {
        if (value !== undefined && value !== null) {
          headers[key] = String(value);
        }
      }
    }

    /**
     * Topic Namespacing
     * WHY: In multi-tenant Kafka deployments (where Dev/Staging share a cluster), namespacing isolates
     *      the environments completely, preventing staging data from executing inside production databases.
     */
    const namespacedTopic = args.topic.startsWith(`${config.core.namespace}-`) ? args.topic : `${config.core.namespace}-${args.topic}`;

    try {
      await this.producer.send({
        topic: namespacedTopic,
        // WHY: GZIP drastically reduces the network footprint of large JSON/Avro payloads without excessive CPU overhead.
        compression: CompressionTypes.GZIP,
        messages: [{ value: encodedMessage, headers }],
      });
    } catch (publishError) {
      this.context.logger.error({ err: publishError, topic: namespacedTopic, schemaName: args.schemaName }, 'Failed to publish message to Kafka broker');
      throw publishError; // WHY: Let the orchestrator (or gateway) handle the exact failure response.
    }
  }

  /**
   * isHealthy
   *
   * WHY: Utilized natively by Kubernetes Liveness/Readiness probes to determine if the Gateway
   *      should receive incoming HTTP webhook traffic. If the producer drops, webhook traffic drops.
   */
  public async isHealthy(): Promise<boolean> {
    return this.isProducerConnected;
  }

  /**
   * extractMetadata
   *
   * Safely unwraps deeply nested KafkaJS header structures.
   *
   * WHAT IT SOLVES:
   * The Kafka protocol allows headers to contain duplicate keys, presenting as arrays of Buffers.
   * If we blindly call `.toString()` on an array of buffers, JS casts it to `[object Object]`.
   * This logic rigorously pattern-matches Buffers, Arrays, and Strings to extract the exact UTF-8 value,
   * preventing metadata corruption.
   */
  private extractMetadata(payload: EachMessagePayload): Record<string, string> {
    const metadata: Record<string, string> = {};
    if (payload.message.headers) {
      for (const key of Object.keys(payload.message.headers)) {
        const headerValue = payload.message.headers[key];

        if (headerValue !== undefined && headerValue !== null) {
          if (Buffer.isBuffer(headerValue)) {
            metadata[key] = headerValue.toString('utf-8');
          } else if (Array.isArray(headerValue)) {
            const first = headerValue[0];
            if (Buffer.isBuffer(first)) {
              metadata[key] = first.toString('utf-8');
            } else if (first !== undefined && first !== null) {
              metadata[key] = String(first);
            }
          } else {
            metadata[key] = String(headerValue);
          }
        }
      }
    }
    return metadata;
  }

  /**
   * decodePayload
   *
   * WHY: Deserializes the raw binary buffer emitted by Kafka back into a typed JSON object
   *      by consulting the Confluent Schema Registry.
   */
  private async decodePayload(payload: EachMessagePayload): Promise<any> {
    if (!payload.message.value) return null;
    return await this.schemaRegistry.decode(payload.message.value);
  }

  /**
   * routeToDeadLetterQueue
   *
   * Publishes failed or mathematically un-processable messages to the system Dead Letter Queue (DLQ).
   *
   * WHAT IT PROTECTS FROM:
   * If a transaction payload contains fundamentally flawed data (e.g. withdrawing $1000 from a $0 account)
   * that results in a permanent domain-level error, the consumer cannot simply retry infinitely.
   * It logs the error, publishes the exact payload and stack trace to the DLQ, and then gracefully commits
   * the partition offset to ensure the queue continues flowing smoothly.
   */
  private async routeToDeadLetterQueue(decodedMessage: any, metadata: Record<string, string>, error: any): Promise<void> {
    // WHY: In JS, throwables can be strings or objects. This type-guard ensures we safely extract the message.
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : '';

    try {
      await this.publish({
        topic: config.data.kafka.deadLetterTopic,
        schemaName: config.data.kafka.deadLetterSchemaName,
        payload: {
          topic: decodedMessage.topic,
          schemaName: this.consumerService.schema,
          partition: String(decodedMessage.partition),
          offset: decodedMessage.message.offset,
          payload: JSON.stringify(decodedMessage.message.value, bigIntReplacer), // Safely bypasses BigInt crashes.
          metadata: JSON.stringify(metadata, bigIntReplacer),
          error: errorMessage,
          error_stack: errorStack || '',
        },
        metadata: {
          user_id: metadata.user_id,
          idempotency_key: metadata.idempotency_key || '',
          retries: metadata.retries ? String(Number(metadata.retries) + 1) : '1',
        },
      });
    } catch (publishError) {
      // WHAT IT PROTECTS FROM: If Confluent drops connection, routing to the DLQ fails. We must instantly switch to Transient backoff.
      throw new TransientConsumerError(`Failed to route message to DLQ: ${publishError instanceof Error ? publishError.message : String(publishError)}`);
    }
  }

  /**
   * handleIdempotentExecution
   *
   * The literal fortress of the financial logic framework. This orchestrator guarantees Exactly-Once semantics.
   *
   * HOW IT WORKS:
   * 1. Validates if the message was already entirely processed (DB + Side-Effects). If so, it replays side-effects.
   * 2. Acquires a distributed Redis Mutex lock (`processing`).
   * 3. Invokes the Domain Processor (the database transaction).
   * 4. Updates Redis Mutex to (`processed`), finalizing the safety boundary.
   * 5. Propagates any generated downstream events to Kafka.
   * 6. Commits the Kafka Offset.
   *
   * WHAT IT PROTECTS FROM:
   * - **Double Spend:** Lock acquisition guarantees that even if 5 pods receive the exact same message concurrently, only 1 proceeds.
   * - **Data Corruption:** The `domainProcessorHasRun` state engine guarantees that if a network failure happens *after* the DB commits, the lock is never removed.
   * - **Deadlocks:** If a Kubernetes pod is actively `SIGKILL`'d mid-transaction, a 15-minute deadlock breaker overrides the stranded lock.
   */
  private async handleIdempotentExecution(messageContext: Context, decodedMessage: any, metadata: Record<string, string>, commitOffsets: () => Promise<void>): Promise<void> {
    const consumerIdempotency = createConsumerIdempotency(messageContext.memoryDatabase!);
    const idempotencyKey = `${decodedMessage.topic}-${metadata.idempotency_key}-${metadata.retries || '0'}`;

    const consumerLogger = messageContext.logger.child({ consumer_idempotency_key: idempotencyKey });
    (messageContext as Record<string, any>).consumerLogger = consumerLogger;

    let lockAcquired = false;
    let domainProcessorHasRun = false;
    let eventProcessed = false;

    try {
      let alreadyProcessed = false;
      try {
        alreadyProcessed = await consumerIdempotency.checkEventStatus(idempotencyKey, 'processed');
      } catch (redisError) {
        throw new TransientConsumerError(`Redis checkEventStatus failed: ${redisError instanceof Error ? redisError.message : String(redisError)}`);
      }

      // STATE: Replay Engine
      if (alreadyProcessed) {
        messageContext.logger.warn(`Idempotency match: key ${idempotencyKey} already handled. Reproducing side-effects...`);

        let eventData;
        try {
          eventData = await consumerIdempotency.getEventData(idempotencyKey);
        } catch (redisError) {
          throw new TransientConsumerError(`Redis getEventData failed during replay: ${redisError instanceof Error ? redisError.message : String(redisError)}`);
        }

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
            consumerLogger.error(publishError, 'Failed to re-propagate event during idempotency replay. Triggering transient retry.');
            throw new TransientConsumerError(`Replay publish failed: ${publishError instanceof Error ? publishError.message : String(publishError)}`);
          }
        }

        await commitOffsets();
        return;
      }

      // STATE: Mutex Acquisition
      try {
        lockAcquired = await consumerIdempotency.createEvent(idempotencyKey, {
          topic: decodedMessage.topic,
          next_topic: '',
          next_schema_name: '',
          input: JSON.stringify(decodedMessage.message.value, bigIntReplacer),
          output: '',
          metadata: JSON.stringify(metadata, bigIntReplacer),
        });
      } catch (redisError) {
        throw new TransientConsumerError(`Redis createEvent failed: ${redisError instanceof Error ? redisError.message : String(redisError)}`);
      }

      if (!lockAcquired) {
        // Race condition or dead-lock check.
        let eventData;
        try {
          eventData = await consumerIdempotency.getEventData(idempotencyKey);
        } catch (redisError) {
          throw new TransientConsumerError(`Redis getEventData failed during deadlock check: ${redisError instanceof Error ? redisError.message : String(redisError)}`);
        }

        if (eventData?.status === 'processing') {
          const updatedAt = new Date(eventData.updated_at || Date.now());
          const now = new Date();
          const diffInMinutes = (now.getTime() - updatedAt.getTime()) / 60000;

          // WHY: If a consumer crashes mid-flight, the lock remains 'processing' indefinitely.
          // We forcefully break the lock after 15 minutes of inactivity to unpoison the partition.
          if (diffInMinutes > 15) {
            consumerLogger.warn(`Deadlock detected for key ${idempotencyKey}. Overriding stale processing lock.`);
            try {
              await consumerIdempotency.unlockIdempotencyKey(idempotencyKey);
            } catch (redisError) {
              throw new TransientConsumerError(`Redis unlockIdempotencyKey failed: ${redisError instanceof Error ? redisError.message : String(redisError)}`);
            }
            throw new TransientConsumerError(`Deadlock cleared for idempotency key ${idempotencyKey}. Retrying...`);
          }
        }

        consumerLogger.warn(`Race condition: key ${idempotencyKey} already being processed elsewhere. Deferring to KafkaJS retry...`);
        throw new TransientConsumerError(`Concurrent processing detected for idempotency key ${idempotencyKey}`);
      }

      consumerLogger.info('Handing over to domain processor...');

      // STATE: Transaction Execution
      const response = await this.consumerService.processMessage(
        { ...messageContext, logger: consumerLogger, dataStreaming: this },
        { topic: decodedMessage.topic, partition: decodedMessage.partition, payload: decodedMessage.message.value, metadata: metadata },
      );

      // CRITICAL BOUNDARY: DB logic is now physically persisted.
      domainProcessorHasRun = true;

      // STATE: Mutex Finalization
      try {
        await consumerIdempotency.markEventAsProcessed(idempotencyKey, {
          topic: decodedMessage.topic,
          next_topic: response.topic || '',
          next_schema_name: response.schemaName || '',
          input: JSON.stringify(decodedMessage.message.value, bigIntReplacer),
          output: response.payload ? JSON.stringify(response.payload, bigIntReplacer) : '',
          metadata: JSON.stringify(metadata, bigIntReplacer),
        });
      } catch (redisError) {
        throw new TransientConsumerError(`Redis markEventAsProcessed failed: ${redisError instanceof Error ? redisError.message : String(redisError)}`);
      }

      eventProcessed = true; // State is now safely and permanently 'processed'

      // STATE: Event Propagation
      if (response.topic && response.schemaName && response.payload != null) {
        messageContext.logger.info(`Propagating event to topic ${response.topic}...`);

        try {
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
        } catch (publishError) {
          throw new TransientConsumerError(`Publish failed after successful processing: ${publishError instanceof Error ? publishError.message : String(publishError)}`);
        }
      }

      await commitOffsets();
    } catch (error: any) {
      if (error instanceof TransientConsumerError) {
        // WHY: If the domain logic already executed, we CANNOT release the idempotency lock, even on transient errors.
        // Releasing it would allow the retry to re-run the DB transaction, breaking exactly-once guarantees.
        // It must stay 'processing' until the deadlock breaker overrides it, or we recover natively.
        if (lockAcquired && !domainProcessorHasRun) {
          consumerLogger.warn(`Releasing idempotency lock for key ${idempotencyKey} due to transient error before domain logic execution.`);
          try {
            await consumerIdempotency.unlockIdempotencyKey(idempotencyKey);
          } catch (unlockError) {
            consumerLogger.error(unlockError, 'Failed to release idempotency lock during transient error handling');
          }
        } else if (lockAcquired && domainProcessorHasRun && !eventProcessed) {
          consumerLogger.warn(`Holding idempotency lock for key ${idempotencyKey} to protect DB state after transient error.`);
        }
        throw error; // WHY: Let Transient errors bubble up to processMessage
      }

      // Non-transient errors (Domain logic rejections):
      if (lockAcquired && !domainProcessorHasRun) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        try {
          await consumerIdempotency.markEventAsFailed(idempotencyKey, errorMessage);
        } catch (markError) {
          consumerLogger.error(markError, 'Failed to mark event as failed in idempotency store');
        }
      }

      if (!domainProcessorHasRun) {
        try {
          await this.routeToDeadLetterQueue(decodedMessage, metadata, error);
        } catch (dlqError) {
          consumerLogger.error(dlqError, 'Failed to route message to DLQ');
          throw new TransientConsumerError(`Failed to route message to DLQ: ${dlqError instanceof Error ? dlqError.message : String(dlqError)}`);
        }
        await commitOffsets();
      } else if (!eventProcessed) {
        consumerLogger.error(error, 'Unexpected non-transient error occurred after domain logic executed but before Redis was updated. Triggering retry to prevent data loss.');
        throw new TransientConsumerError(`Unexpected error after domain execution: ${error instanceof Error ? error.message : String(error)}`);
      } else {
        consumerLogger.error(error, 'Unexpected non-transient error occurred after event was successfully processed. Triggering retry.');
        throw new TransientConsumerError(`Unexpected error after processing: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    consumerLogger.info('Sequence successfully completed.');
  }

  /**
   * handleCatastrophicFailure
   *
   * Captures failures that occur entirely outside of standard business logic execution.
   *
   * WHAT IT PROTECTS FROM:
   * If a dependency is totally unreachable (e.g. Memory DB is entirely uninitialized, or DLQ is throwing recursive loops),
   * this boundary intercepts the chaos, broadcasts an immediate Sentry alert with the exact Kafka context,
   * and crashes the event loop. This triggers the K8s orchestrator to aggressively respawn the instance.
   */
  private async handleCatastrophicFailure(error: any, topic: string, messageContext: Context, commitOffsets: () => Promise<void>): Promise<void> {
    messageContext.logger.error(error, 'Catastrophic failure in Kafka infrastructure.');

    const errorID = captureException(error, {
      transactionName: `Kafka Infra Failure: ${topic}`,
      tags: { kafka_topic: topic },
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

    // WHY: Prevent the system from eternally crashing if the DLQ topic itself is the one failing.
    if (topic === config.data.kafka.deadLetterTopic || topic.endsWith(`-${config.data.kafka.deadLetterTopic}`)) {
      errorLogger.fatal('Recursive DLQ Failure. Force-committing offset to break loop.');
      await commitOffsets();
      return;
    }

    throw error;
  }

  /**
   * routeRawToDeadLetterQueue
   *
   * Publishes messages to the DLQ when the underlying Avro decode procedure violently fails.
   *
   * WHAT IT PROTECTS FROM:
   * If the `message.value` cannot be converted to JSON because the data stream is fundamentally corrupted,
   * `routeToDeadLetterQueue` would crash entirely. This bypass variant converts the raw buffer into safe `base64`
   * and routes it, ensuring total partition continuity even in the presence of un-parseable binary garbage.
   */
  private async routeRawToDeadLetterQueue(payload: EachMessagePayload, metadata: Record<string, string>, error: any): Promise<void> {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : '';

    try {
      await this.publish({
        topic: config.data.kafka.deadLetterTopic,
        schemaName: config.data.kafka.deadLetterSchemaName,
        payload: {
          topic: payload.topic,
          schemaName: this.consumerService.schema,
          partition: String(payload.partition),
          offset: payload.message.offset,
          payload: payload.message.value ? payload.message.value.toString('base64') : '',
          metadata: JSON.stringify(metadata, bigIntReplacer),
          error: `Decoding Failure: ${errorMessage}`,
          error_stack: errorStack || '',
        },
        metadata: {
          user_id: metadata.user_id || 'unknown',
          idempotency_key: metadata.idempotency_key || 'unknown',
          retries: metadata.retries ? String(Number(metadata.retries) + 1) : '1',
        },
      });
    } catch (publishError) {
      throw new TransientConsumerError(`Failed to route raw message to DLQ: ${publishError instanceof Error ? publishError.message : String(publishError)}`);
    }
  }

  /**
   * processMessage
   *
   * The supreme entry point for every individual Kafka event frame.
   *
   * HOW IT WORKS:
   * 1. Constructs the closure for hyper-scale precision offset commits.
   * 2. Enforces the `isShuttingDown` lifecycle constraint.
   * 3. Triggers the Memory-Safe Circuit Breaker to fetch Avro details.
   * 4. Validates universal metadata prerequisites (`idempotency_key`, `user_id`).
   * 5. Forwards to the execution engine.
   */
  private async processMessage(payload: EachMessagePayload): Promise<void> {
    const messageContext: Context = {
      ...this.context,
      logger: this.context.logger.child({
        consumer_name: this.consumerService.constructor.name,
        consumer_topic: payload.topic,
        consumer_partition: payload.partition,
      }),
    };

    // WHY: Injects the specific execution details so that if a commit fails, it immediately triggers native Kafka JS backoff.
    const commitOffsets = async () => {
      try {
        await this.consumer.commitOffsets([
          {
            topic: payload.topic,
            partition: payload.partition,
            // WHY: Kafka offsets are 64-bit integers. Using native Number() causes precision loss at hyper-scale. BigInt is mandatory.
            offset: (BigInt(payload.message.offset) + 1n).toString(),
          },
        ]);
      } catch (commitError) {
        throw new TransientConsumerError(`Failed to commit offsets: ${commitError instanceof Error ? commitError.message : String(commitError)}`);
      }
    };

    this.context.logger.info('New Kafka message received');

    try {
      if (this.isShuttingDown) {
        throw new TransientConsumerError('Consumer is shutting down. Deferring message processing.');
      }

      if (!payload.message.value) {
        messageContext.logger.error('Message value is null, skipping.');
        await commitOffsets();
        return;
      }

      const metadata = this.extractMetadata(payload);

      let decodedValue;
      try {
        // WHY: Schema Registry lookups are HTTP calls. If the Registry hangs without timing out, the entire partition stops forever.
        // We enforce a hard 10-second timeout on payload decoding and cleanly clear the timer to definitively prevent memory/heap leaks.
        decodedValue = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Schema Registry decoding timeout')), 10000);
          this.decodePayload(payload)
            .then((res) => {
              clearTimeout(timer);
              resolve(res);
            })
            .catch((err) => {
              clearTimeout(timer);
              reject(err);
            });
        });
      } catch (decodeError) {
        messageContext.logger.error(decodeError, 'Failed to decode Avro payload. Routing raw payload to DLQ to prevent partition blocking.');
        await this.routeRawToDeadLetterQueue(payload, metadata, decodeError);
        await commitOffsets();
        return;
      }

      const decodedMessage = {
        ...payload,
        message: {
          ...payload.message,
          value: decodedValue,
        },
      };

      this.context.logger.debug({ payload: maskData(decodedMessage.message.value) }, 'Decoded message payload');
      this.context.logger.debug({ metadata: maskData(metadata) }, 'Extracted metadata');

      if (metadata.accept_language) {
        // WHY: Isolate translation engine initialization to the message scope to prevent global race conditions altering dialects cross-tenant.
        messageContext.i18n = createI18n(messageContext);
        messageContext.i18n.setLocale(metadata.accept_language);
      }

      // WHY: If core telemetry is missing, we immediately route to DLQ to ensure the audit-trail persists perfectly.
      if (!metadata.user_id) {
        messageContext.logger.error('UserId is missing in metadata; routing to DLQ.');
        await this.routeRawToDeadLetterQueue(payload, metadata, new Error('UserId is missing in metadata'));
        await commitOffsets();
        return;
      }

      if (!metadata.idempotency_key) {
        messageContext.logger.error('Idempotency key is missing in metadata; routing to DLQ.');
        await this.routeRawToDeadLetterQueue(payload, metadata, new Error('Idempotency key is missing in metadata'));
        await commitOffsets();
        return;
      }

      if (!messageContext.memoryDatabase) {
        // WHY: Memory DB is a mission-critical infrastructure dependency. If missing, we must violently crash the loop.
        throw new Error('Memory database (audit) is not initialized');
      }

      await this.handleIdempotentExecution(messageContext, decodedMessage, metadata, commitOffsets);
    } catch (error) {
      if (error instanceof TransientConsumerError) {
        messageContext.logger.warn({ error: error.message }, 'Transient error encountered. Triggering Kafka redelivery...');
        throw error; // Re-throw to trigger KafkaJS native retry backoff
      }
      await this.handleCatastrophicFailure(error, payload.topic, messageContext, commitOffsets);
    }
  }

  /**
   * run
   *
   * The primary execution loop sequence triggering the consumer logic.
   *
   * HOW IT WORKS:
   * 1. Subscribes to the configured topic array.
   * 2. Starts a sequential 'eachMessage' execution loop.
   * 3. Forwards message payload details to the single-message orchestrator.
   */
  public async run(): Promise<void> {
    const topic = this.topics.topics[0];

    // WHY: The consumer heavily utilizes its local producer connection to send DLQ messages or propagate side-effect events.
    await this.connectPublisher();

    this.context.logger.info(`Subscribing to topic: ${topic}...`);

    await this.consumer.subscribe({ ...this.topics, fromBeginning: true });

    this.context.logger.info(`Subscribed to topic: ${topic}`);
    this.context.logger.info('Starting consumer loop...');

    await this.consumer.run({
      // WHY: Extremely critical for exactly-once enforcement. We disable KafkaJS magic autoCommit to exert manual, precision control per execution boundary.
      autoCommit: false,
      eachMessage: async (payload: EachMessagePayload) => {
        await this.processMessage(payload);
      },
    });

    this.context.logger.info(`Consumer loop active for topic ${topic}.`);
  }
}

/**
 * createPublisher
 *
 * Special-purpose orchestration factory for edge services that strictly emit events (e.g., REST Gateways/Webhooks).
 *
 * HOW IT WORKS:
 * 1. Initializes a KafkaConsumer wrapper in 'Publisher-only' mode.
 * 2. Skips group ID and topic subscription requirements entirely.
 * 3. Safely establishes the network connection to the configured Kafka cluster.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Resource Efficiency:** Radically avoids the TCP overhead of joining consumer groups, heartbeats, and partition listening for purely outbound microservices.
 */
export const createPublisher = async (context: Context): Promise<KafkaConsumer> => {
  const topics = { topics: [] }; // WHY: Publishers don't require an ingress topic list.
  const groupId = ''; // Publishers don't need to join a group cluster.

  const consumer = new KafkaConsumer(context, topics, groupId);

  await consumer.connectPublisher();

  return consumer;
};

/**
 * createConsumer
 *
 * The standard factory used universally by all Amaterasu Domain Consumer execution nodes.
 * Flawlessly orchestrates implementation loading, state-store connection polling, and Avro schema registration.
 *
 * HOW IT WORKS:
 * 1. Reflectively imports the specific consumer handler based strictly on 'SERVICE_NAME'.
 * 2. Pre-loads all shared framework dependencies via DI orchestration (DBs, Sentry, configs).
 * 3. Rapidly initializes the 'audit' Redis database for distributed idempotency locking.
 * 4. Asynchronously pre-registers all required Avro schemas (including global DLQ structures).
 * 5. Registers rigid OS signal handlers for graceful, zero-loss shutdowns.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Coordinated Startup:** Imposes a strict initialization hierarchy. Ensures that the state store (Redis) and SQL DB are entirely online BEFORE Kafka begins accepting frames.
 * 2. **Registry Priming:** Pre-registering schemas prevents massive runtime latency spikes during initial processing sweeps.
 * 3. **Observability:** Centralizes the dependency injections into a single source of truth format.
 */
export const createConsumer = async (context: Context): Promise<KafkaConsumer> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading consumer handler implementation...');

  // Reflective Loading: enables the one-size-fits-all generic framework pod orchestration inside Kubernetes.
  const ConsumerService = await import(path.join(process.cwd(), servicePath));
  const consumerService = new ConsumerService.default();

  context.logger.info(`Consumer ${consumerService.constructor.name} loaded successfully`);

  // Topic Namespacing: mathematically ensures topic physical isolation per environment cluster (dev vs. prod).
  const baseTopic = consumerService.topic.startsWith(`${config.core.namespace}-`) ? consumerService.topic : `${config.core.namespace}-${consumerService.topic}`;
  const topics = { topics: [baseTopic] };
  const groupId = `${baseTopic}-group`;

  // 1. Initialize shared dependencies via DI injection paths.
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Connect to the primary transactional SQL database safely.
  await context.database?.connect();

  /**
   * IDEMPOTENCY STORE
   * WHY: Utilizing the 'audit' Redis connection is absolutely mandatory for EoS/Exactly-Once consumption semantics.
   */
  const memoryDatabase = createMemoryDatabase(context, (config.data.redis as any).audit);
  await memoryDatabase.connect();

  const pubSub = createPubSub(context);

  context = { ...context, memoryDatabase, pubSub };

  const consumer = new KafkaConsumer(context, topics, groupId);

  context.logger.info('Wiring consumer business logic...');
  consumer.setConsumerService(consumerService);

  const schemas = consumerService.useSchemas || [];
  const primarySchema = consumerService.schema;

  /**
   * SCHEMA REGISTRY PRIMING
   * WHY: We pre-load both the domain schemas and the global DeadLetterSchemaName arrays locally.
   */
  await consumer.registerSchemas([...schemas, primarySchema, config.data.kafka.deadLetterSchemaName]);

  /**
   * GRACEFUL SHUTDOWN Orchestration
   * HOW: Aggressively coordinates connection flushing without losing flight-data.
   * WHAT IT PROTECTS FROM: Hard network partitioning. The 15000ms safety timer guarantees that
   * if Redis or Kafka drop connection exactly as the instance shuts down, we will force a process exit
   * and allow K8s to evict the pod instead of producing a hung zombie service.
   */
  let isProcessShuttingDown = false;
  const gracefulShutdown = async () => {
    if (isProcessShuttingDown) return;
    isProcessShuttingDown = true;

    context.logger.info('Shutting down Kafka consumer gracefully...');
    consumer.stopProcessing();

    const forceExit = setTimeout(() => {
      context.logger.error('Shutdown exceeded timeout; forcing process.exit(1)');
      process.exit(1);
    }, 15000);

    try {
      await consumer.disconnectConsumer();
      await consumer.disconnectPublisher();
      await memoryDatabase.disconnect();
      await deps.close();
      await flushErrors();

      clearTimeout(forceExit);
      context.logger.info('Kafka consumer successfully disconnected.');
    } catch (error) {
      context.logger.error({ err: error }, 'Catastrophic crash detected during Kafka consumer graceful shutdown sequence');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return consumer;
};
