import { IMemoryDatabase } from '@framework/interfaces/memory';

type EventData = {
  topic: string;
  next_topic: string;
  next_schema_name: string;
  input: string;
  output: string;
  metadata: string;
};

export class ConsumerIdempotency {
  private readonly client: IMemoryDatabase;
  private readonly expirationInSeconds: number;

  constructor(client: IMemoryDatabase) {
    this.client = client;
    this.expirationInSeconds = 8 * 24 * 60 * 60; // 8 days
  }

  public async checkEventStatus(idempotencyKey: string, status: string): Promise<boolean> {
    return await this.client.hashSetHasProperty(idempotencyKey, 'status', status);
  }

  public async createEvent(idempotencyKey: string, data: EventData): Promise<void> {
    const eventData = { ...data, status: 'processing', archived: 'false' };

    await this.client.createHashSet(idempotencyKey, eventData, this.expirationInSeconds);
  }

  public async markEventAsProcessed(idempotencyKey: string, data: EventData): Promise<void> {
    const dataToUpdate = {
      next_topic: data.next_topic,
      next_schema_name: data.next_schema_name,
      output: data.output,
      status: 'processed',
      processed_at: new Date().toISOString(),
    };

    await this.client.updateHashSet(idempotencyKey, dataToUpdate);
  }

  public async getEventData(idempotencyKey: string): Promise<Record<string, string> | null> {
    return await this.client.getHashSet(idempotencyKey);
  }

  public async unlockIdempotencyKey(idempotencyKey: string): Promise<void> {
    await this.client.deleteHashSet(idempotencyKey);
  }

  public async archiveEvent(idempotencyKey: string): Promise<void> {
    const dataToUpdate = {
      archived: 'true',
      archived_at: new Date().toISOString(),
    };

    await this.client.updateHashSet(idempotencyKey, dataToUpdate);
  }
}

export const createConsumerIdempotency = (client: IMemoryDatabase): ConsumerIdempotency => {
  return new ConsumerIdempotency(client);
};
