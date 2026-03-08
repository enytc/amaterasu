import { IMemoryDatabase } from '@framework/interfaces/memory';

/**
 * Interface representing the structure of an event's data for idempotency.
 */
export interface EventData {
  topic: string;
  next_topic: string;
  next_schema_name: string;
  input: string;
  output: string;
  metadata: string;
  status?: string;
  error?: string;
  archived?: string;
  processed_at?: string;
  failed_at?: string;
  archived_at?: string;
  updated_at?: string;
}

/**
 * Manages idempotency for consumer events using a memory database (DragonflyDB/Redis).
 * Ensures that events are processed exactly once (or results are reused) and handles recovery.
 */
export class ConsumerIdempotency {
  private readonly client: IMemoryDatabase;
  private readonly expirationInSeconds: number;

  /**
   * Creates an instance of ConsumerIdempotency.
   * @param client The memory database client.
   * @param expirationInSeconds Duration in seconds to keep the idempotency key. Defaults to 8 days (691200 seconds).
   */
  constructor(client: IMemoryDatabase, expirationInSeconds: number = 8 * 24 * 60 * 60) {
    this.client = client;
    this.expirationInSeconds = expirationInSeconds;
  }

  /**
   * Checks if an event with the given idempotency key has a specific status.
   * @param idempotencyKey The unique key for the event.
   * @param status The status to check for (e.g., 'processing', 'processed').
   * @returns True if the status matches, otherwise false.
   */
  public async checkEventStatus(idempotencyKey: string, status: string): Promise<boolean> {
    return await this.client.hashSetHasProperty(idempotencyKey, 'status', status);
  }

  /**
   * Creates a new event entry with 'processing' status.
   * This is used to mark the start of processing or to take over a crashed processing attempt.
   *
   * CRITICAL: This method uses an atomic Lua script to ensure we DO NOT overwrite an event
   * that has already been successfully 'processed'. This is the core protection against
   * duplicate processing in distributed environments.
   *
   * @param idempotencyKey The unique key for the event.
   * @param data The initial event data.
   * @returns Promise resolving to true if created, false if skipped because it was already processed.
   */
  public async createEvent(idempotencyKey: string, data: EventData): Promise<boolean> {
    const eventData: Record<string, string> = {
      ...data,
      status: 'processing',
      archived: 'false',
      updated_at: new Date().toISOString(),
    };

    // Use atomic check-and-set to prevent race conditions.
    return await this.client.createHashSetIfNotProcessed(idempotencyKey, eventData, this.expirationInSeconds);
  }

  /**
   * Marks an event as successfully processed and stores the result.
   * @param idempotencyKey The unique key for the event.
   * @param data The result data including output and next topics.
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

    await this.client.updateHashSet(idempotencyKey, dataToUpdate);
  }

  /**
   * Marks an event as failed.
   * Useful for tracking events that failed logic validation or were moved to DLQ.
   * @param idempotencyKey The unique key for the event.
   * @param error The error message.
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
   * Retrieves the stored data for an event.
   * @param idempotencyKey The unique key for the event.
   * @returns The event data as a record, or null if not found.
   */
  public async getEventData(idempotencyKey: string): Promise<Record<string, string> | null> {
    return await this.client.getHashSet(idempotencyKey);
  }

  /**
   * Unlocks (deletes) an idempotency key.
   * Use with caution as this removes the idempotency protection.
   * @param idempotencyKey The unique key to delete.
   */
  public async unlockIdempotencyKey(idempotencyKey: string): Promise<void> {
    await this.client.deleteHashSet(idempotencyKey);
  }

  /**
   * Marks an event as archived.
   * @param idempotencyKey The unique key for the event.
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
 * @param client The memory database client.
 * @param expirationInSeconds Optional expiration time in seconds.
 * @returns A new ConsumerIdempotency instance.
 */
export const createConsumerIdempotency = (client: IMemoryDatabase, expirationInSeconds?: number): ConsumerIdempotency => {
  return new ConsumerIdempotency(client, expirationInSeconds);
};
