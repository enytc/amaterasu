// Application imports
import { Context } from '@framework/interfaces/context'; // The application context type.

/**
 * IKafkaConsumer Interface
 *
 * Defines the contract for the high-level Kafka wrapper.
 * This abstraction allows for swapping the underlying implementation (e.g., KafkaJS vs. librdkafka)
 * or mocking in tests without changing business logic.
 */
export interface IKafkaConsumer {
  /**
   * Assigns the business logic handler (consumer service) to this Kafka consumer instance.
   * @param service The implementation of IConsumer containing the message processing logic.
   */
  setConsumerService: (service: IConsumer) => void;

  /**
   * Connects the consumer to the Kafka broker/cluster.
   */
  connectConsumer: () => Promise<void>;

  /**
   * Gracefully disconnects the consumer from the broker.
   */
  disconnectConsumer: () => Promise<void>;

  /**
   * Connects the producer (publisher) to the Kafka broker/cluster.
   */
  connectPublisher: () => Promise<void>;

  /**
   * Gracefully disconnects the producer from the broker.
   */
  disconnectPublisher: () => Promise<void>;

  /**
   * Starts the consumption loop, subscribing to topics and processing messages.
   */
  run: () => Promise<void>;

  /**
   * Registers Avro schemas with the Schema Registry.
   * @param schemaPaths List of relative paths (e.g., 'domains/user/schemas/events') to schema definitions.
   */
  registerSchemas: (schemaPaths: Array<string>) => Promise<void>;

  /**
   * Publishes a message to a Kafka topic.
   * @param args The payload details including topic, schema name, and data.
   */
  publish: (args: ConsumerPublish) => Promise<void>;

  /**
   * Checks the health of the connection (usually the producer's connectivity).
   * @returns True if healthy, false otherwise.
   */
  isHealthy(): Promise<boolean>;
}

/**
 * Represents the raw payload received from a Kafka consumer event.
 */
export type ConsumerPayload = {
  topic: string; // The topic the message was received on.
  partition: number; // The partition ID.
  payload: any; // The deserialized message body (typically a JSON object from Avro).
  metadata: Record<string, any>; // Headers and other metadata extracted from the message.
};

/**
 * Defines the structure of the response expected from a Consumer Service's processMessage method.
 * If populated, this data acts as a "reply" or "next step" in an event chain.
 */
export type ConsumerResponse = {
  topic?: string; // The destination topic for the response.
  schemaName?: string; // The schema to use for serializing the response payload.
  payload?: Record<string, any>; // The data to send.
  metadata?: Record<string, any>; // Additional metadata to attach to the response message.
};

/**
 * Arguments required to publish a message via the IKafkaConsumer.
 */
export type ConsumerPublish = {
  topic: string; // Target topic.
  schemaName: string; // Avro schema name for serialization.
  payload: any; // The data object to be serialized.
  metadata?: Record<string, string>; // Headers (note: Kafka headers are usually strings or buffers).
};

/**
 * IConsumer Interface
 *
 * Contract for a Consumer Service (Business Logic).
 * Implementing classes handle the specific processing for a given domain/topic.
 */
export interface IConsumer {
  readonly topic: string; // The primary topic this consumer subscribes to.
  readonly schema: string; // The schema name used to decode messages from this topic.
  readonly useSchemas: Array<string>; // List of schemas this consumer needs to read/write.

  /**
   * The core logic handler.
   * @param context The application context.
   * @param payload The incoming message data.
   * @returns A promise resolving to a response (which may trigger a downstream event).
   */
  processMessage: (context: Context, payload: ConsumerPayload) => Promise<ConsumerResponse>;
}
