// Application imports
import { Context } from '@framework/interfaces/context'; // Import the application context to provide access to shared resources like logger and database during message processing.

/**
 * IKafkaConsumer Interface
 *
 * Defines the contract for the high-level Kafka wrapper responsible for cluster connectivity and message orchestration.
 *
 * HOW IT WORKS:
 * 1. It abstracts the underlying Kafka library (e.g., KafkaJS) into a standardized set of lifecycle methods.
 * 2. It manages both the Producer (for publishing) and the Consumer (for receiving) roles within a single instance.
 * 3. It integrates with the Schema Registry to ensure that all outgoing messages adhere to defined Avro contracts.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Vendor Agnosticism:** This abstraction allows for swapping the underlying implementation (e.g., moving to a C++-based driver for performance) without changing business logic.
 * 2. **Resilience:** Centralizing the logic for connection management, heartbeats, and retries ensures consistent reliability across all services.
 * 3. **Developer Experience:** By providing a simplified `publish` and `run` interface, developers can focus on business logic rather than Kafka protocol nuances.
 */
export interface IKafkaConsumer {
  /**
   * Assigns the business logic handler (consumer service) to this Kafka consumer instance.
   * WHY: Decouples the message transport layer from the specific domain processing logic.
   * @param service The implementation of IConsumer containing the message processing logic.
   */
  setConsumerService: (service: IConsumer) => void;

  /**
   * Connects the consumer to the Kafka broker/cluster.
   * WHY: Establishes the initial L7 connection required to join a consumer group.
   */
  connectConsumer: () => Promise<void>;

  /**
   * Gracefully disconnects the consumer from the broker.
   * WHY: Triggers a rebalance and ensures that remaining nodes take over the partitions immediately.
   */
  disconnectConsumer: () => Promise<void>;

  /**
   * Connects the producer (publisher) to the Kafka broker/cluster.
   * WHY: Prepares the internal buffer and network connection for zero-latency publishing.
   */
  connectPublisher: () => Promise<void>;

  /**
   * Gracefully disconnects the producer from the broker.
   * WHY: Ensures all pending messages in the producer's internal queue are flushed before shutdown.
   */
  disconnectPublisher: () => Promise<void>;

  /**
   * Starts the consumption loop, subscribing to topics and processing messages.
   * WHY: Initiates the "poll" cycle that keeps the consumer active and processing data from the partitions.
   */
  run: () => Promise<void>;

  /**
   * Registers Avro schemas with the Schema Registry.
   * WHY: Ensures that the system is aware of the data contracts before attempting to serialize or deserialize messages.
   * @param schemaPaths List of relative paths (e.g., 'domains/user/schemas/events') to schema definitions.
   */
  registerSchemas: (schemaPaths: Array<string>) => Promise<void>;

  /**
   * Publishes a message to a Kafka topic using Avro serialization.
   * WHY: Provides a unified way to send structured, schema-validated events to downstream consumers.
   * @param args The payload details including topic, schema name, and data.
   */
  publish: (args: ConsumerPublish) => Promise<void>;

  /**
   * Checks the health of the connection (usually the producer's connectivity).
   * WHY: Used by Kubernetes liveness/readiness probes to determine service stability.
   * @returns True if healthy, false otherwise.
   */
  isHealthy(): Promise<boolean>;
}

/**
 * ConsumerPayload Type
 *
 * Represents the raw payload received from a Kafka consumer event after deserialization.
 * WHY: Provides a consistent structure for handlers regardless of the original message format or partition.
 */
export type ConsumerPayload = {
  topic: string; // The topic the message was received on.
  partition: number; // The partition ID where the message was stored.
  payload: any; // The deserialized message body (typically a JSON object from the Avro buffer).
  metadata: Record<string, any>; // Headers and other metadata (like correlation IDs) extracted from the message.
};

/**
 * ConsumerResponse Type
 *
 * Defines the structure of the response expected from a Consumer Service's processMessage method.
 * WHY: Enables event chaining by allowing a consumer to declare the "next step" in a workflow as a return value.
 */
export type ConsumerResponse = {
  topic?: string; // The destination topic for the next event in the chain.
  schemaName?: string; // The schema to use for serializing the next event's payload.
  payload?: Record<string, any>; // The data to be sent in the response message.
  metadata?: Record<string, any>; // Additional headers or metadata to attach to the response message.
};

/**
 * ConsumerPublish Type
 *
 * Arguments required to publish a message via the IKafkaConsumer.
 * WHY: Capsulates all necessary data for a schema-validated publish operation.
 */
export type ConsumerPublish = {
  topic: string; // Target topic to publish to.
  schemaName: string; // The specific Avro schema name registered in the Schema Registry.
  payload: any; // The raw data object to be serialized into the Avro format.
  metadata?: Record<string, string>; // Optional headers to attach to the Kafka record.
};

/**
 * IConsumer Interface
 *
 * Contract for a Consumer Service (Business Logic Handler).
 *
 * HOW IT WORKS:
 * 1. Implementing classes define the business logic for a specific domain/topic.
 * 2. They declare their subscription topic and the schemas they intend to use.
 * 3. The `processMessage` method is called by the framework whenever a relevant message is received.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Modular Consistency:** Every consumer follows the same pattern, making the event flow easy to trace and maintain.
 * 2. **Schema Enforcement:** By declaring `useSchemas`, the framework can pre-validate and register all necessary contracts at startup.
 * 3. **Functional Purity:** The interface hides the complexities of Kafka, presenting the event as a simple request/response-like pattern.
 */
export interface IConsumer {
  readonly topic: string; // The primary topic this consumer subscribes to.
  readonly schema: string; // The schema name used to decode messages from the primary topic.
  readonly useSchemas: Array<string>; // List of additional schemas this consumer needs for downstream publishing.

  /**
   * The core business logic handler for the incoming event.
   * WHY: Isolates domain logic from the underlying infrastructure.
   * @param context The application context (tracing, logging, database).
   * @param payload The incoming message data.
   * @returns A promise resolving to a response (which may trigger the next event in the workflow).
   */
  processMessage: (context: Context, payload: ConsumerPayload) => Promise<ConsumerResponse>;
}
