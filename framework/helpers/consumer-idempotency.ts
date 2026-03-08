// Application imports
import { IMemoryDatabase } from '@framework/interfaces/memory'; // Import the memory database interface to perform atomic operations in Redis/DragonflyDB.

/**
 * EventData Interface
 *
 * Defines the persistent schema for an event's state in the idempotency store.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Complete Traceability:** Stores both input and output alongside transition metadata to allow for "Reply" scenarios if a consumer restarts.
 */
export interface EventData {
  /**
   * The source Kafka topic.
   * WHY: Identifies the origin of the message for audit trails.
   */
  topic: string;

  /**
   * The destination Kafka topic.
   * WHY: Documents where the result was (or will be) published.
   */
  next_topic: string;

  /**
   * The Avro schema name for the output.
   * WHY: Ensures the result can be correctly deserialized during recovery.
   */
  next_schema_name: string;

  /**
   * Stringified input payload.
   * WHY: Essential for detecting if the same key was used with different data (poison pill detection).
   */
  input: string;

  /**
   * Stringified output payload.
   * WHY: Allows the consumer to skip re-execution and return the previous result directly.
   */
  output: string;

  /**
   * Contextual metadata (headers, tracing IDs).
   * WHY: Preserves the request's lineage across retries.
   */
  metadata: string;

  /**
   * Current lifecycle status ('processing', 'processed', 'failed').
   * WHY: The primary flag for the state machine logic.
   */
  status?: string;

  /**
   * Error message if the status is 'failed'.
   * WHY: Provides diagnostic context for DLQ monitoring.
   */
  error?: string;

  /**
   * Boolean flag for archival.
   */
  archived?: string;

  /**
   * ISO Timestamp of successful completion.
   */
  processed_at?: string;

  /**
   * ISO Timestamp of last failure.
   */
  failed_at?: string;

  /**
   * ISO Timestamp of archival.
   */
  archived_at?: string;

  /**
   * ISO Timestamp of last state modification.
   */
  updated_at?: string;
}

/**
 * ConsumerIdempotency Class
 *
 * Implements the "Exactly-Once" processing pattern for Kafka consumers.
 *
 * HOW IT WORKS:
 * 1. When a message arrives, the consumer generates a unique key (usually `deriveIdempotencyKey(payload)`).
 * 2. It attempts to `createEvent` in Redis with status 'processing'.
 * 3. The `createHashSetIfNotProcessed` Lua script ensures that if the status is already 'processed', the attempt is rejected.
 * 4. If the event is already 'processed', the consumer re-uses the stored `output` instead of running logic.
 * 5. If successful, it calls `markEventAsProcessed`.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Distributed Safety:** Kafka might deliver the same message multiple times (At-Least-Once). This class transforms that into Exactly-Once at the business logic layer.
 * 2. **Performance:** Using Redis Hashes and Lua scripts minimizes network roundtrips and ensures absolute atomicity.
 * 3. **Resilience:** By storing the `output` and `next_topic`, we can recover from a crash that happened after logic execution but before Kafka acknowledgement.
 */
export class ConsumerIdempotency {
  private readonly client: IMemoryDatabase;
  private readonly expirationInSeconds: number;

  /**
   * Initializes the manager with a specific Redis client and default TTL.
   *
   * @param client The memory database instance.
   * @param expirationInSeconds How long to remember the result. Defaults to 8 days to cover long weekends/retries.
   */
  constructor(client: IMemoryDatabase, expirationInSeconds: number = 8 * 24 * 60 * 60) {
    this.client = client;
    this.expirationInSeconds = expirationInSeconds;
  }

  /**
   * Quickly checks the current status of an idempotency key.
   * WHY: Allows for fast-path exits if an event is already being handled elsewhere.
   * @param idempotencyKey The unique hash of the event.
   * @param status The target status to verify (e.g., 'processed').
   */
  public async checkEventStatus(idempotencyKey: string, status: string): Promise<boolean> {
    return await this.client.hashSetHasProperty(idempotencyKey, 'status', status);
  }

  /**
   * Transitions an event to 'processing' status, locking it for the current worker.
   *
   * HOW IT WORKS:
   * Uses an atomic check-and-set operation. If the key exists and its status is 'processed', it returns false.
   *
   * WHY: This is the critical gatekeeper. It prevents a second worker from starting work on a completed or active task.
   *
   * @param idempotencyKey The unique event identifier.
   * @param data The initial data context.
   * @returns True if the lock was acquired, false if the event was already processed.
   */
  public async createEvent(idempotencyKey: string, data: EventData): Promise<boolean> {
    const eventData: Record<string, string> = {
      ...data,
      status: 'processing',
      archived: 'false',
      updated_at: new Date().toISOString(),
    };

    // Use atomic operation to ensure thread-safety across multiple instances.
    return await this.client.createHashSetIfNotProcessed(idempotencyKey, eventData, this.expirationInSeconds);
  }

  /**
   * Finalizes the event state machine upon successful business logic completion.
   * WHY: Stores the output so that future duplicate messages can simply return the cached result.
   */
  public async markEventAsProcessed(idempotencyKey: string, data: EventData): Promise<void> {
    const dataToUpdate = {
      next_topic: data.next_topic,
      next_schema_name: data.next_schema_name,
      output: data.output,
      metadata: data.metadata,
      status: 'processed',
      processed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // Partial update to the existing hash in Redis.
    await this.client.updateHashSet(idempotencyKey, dataToUpdate);
  }

  /**
   * Updates the event to a failed state.
   * WHY: Useful for debugging and monitoring failed attempts without losing the idempotency lock (if appropriate).
   */
  public async markEventAsFailed(idempotencyKey: string, error: string): Promise<void> {
    const dataToUpdate = {
      status: 'failed',
      error,
      failed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await this.client.updateHashSet(idempotencyKey, dataToUpdate);
  }

  /**
   * Retrieves the full state of an event.
   * WHY: Used during recovery to pull the `output` and `next_topic` for a 'processed' event.
   */
  public async getEventData(idempotencyKey: string): Promise<Record<string, string> | null> {
    return await this.client.getHashSet(idempotencyKey);
  }

  /**
   * Manual override to remove an idempotency key.
   * WARNING: ONLY use this for administrative resets or testing, as it allows for duplicate processing.
   */
  public async unlockIdempotencyKey(idempotencyKey: string): Promise<void> {
    await this.client.deleteHashSet(idempotencyKey);
  }

  /**
   * Marks an event as archived, indicating it's no longer actively managed but should be kept until TTL.
   */
  public async archiveEvent(idempotencyKey: string): Promise<void> {
    const dataToUpdate = {
      archived: 'true',
      archived_at: new Date().toISOString(),
    };

    await this.client.updateHashSet(idempotencyKey, dataToUpdate);
  }
}

/**
 * Factory function to create a ConsumerIdempotency instance.
 * WHY: Provides a clean entry point for dependency injection within the context builder.
 */
export const createConsumerIdempotency = (client: IMemoryDatabase, expirationInSeconds?: number): ConsumerIdempotency => {
  return new ConsumerIdempotency(client, expirationInSeconds);
};
