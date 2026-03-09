// Application imports
import { IMemoryDatabase } from '@framework/interfaces/memory'; // Import the memory database interface to persist progress descriptors in Redis.

/**
 * CronJobCheckpoint Class
 *
 * Implements a "Resume-able" pattern for scheduled tasks.
 *
 * HOW IT WORKS:
 * 1. Long-running cron jobs (e.g., daily archival) use this class to save their progress.
 * 2. On the next execution (or after a crash), the job reads the checkpoint to see where it left off.
 * 3. This transforms monolithic "process-everything" jobs into incremental background tasks.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Fault Tolerance:** If a 10-hour job crashes at hour 9, it can resume from the last saved state instead of starting over.
 * 2. **Performance:** Prevents re-processing data in catch-up scenarios after outages.
 * 3. **Decoupling:** Uses Redis instead of the primary DB to avoid locking overhead on high-traffic tables.
 */
export class CronJobCheckpoint {
  private readonly client: IMemoryDatabase;
  private readonly ttl: number;

  /**
   * Initializes the checkpoint manager.
   *
   * @param client The Redis/DragonflyDB instance.
   * @param ttl How long to keep the checkpoint data. Defaults to 7 days.
   */
  constructor(client: IMemoryDatabase, ttl: number = 604800) {
    if (!client) {
      throw new Error('CronJobCheckpoint: IMemoryDatabase client is fundamentally required but was not provided.');
    }
    if (typeof ttl !== 'number' || ttl <= 0 || !Number.isInteger(ttl)) {
      throw new Error(`CronJobCheckpoint: 'ttl' must be a strictly positive integer, received ${ttl}`);
    }

    this.client = client;
    this.ttl = ttl;
  }

  /**
   * Retrieves the previously stored state for a given job.
   *
   * @param jobName The unique identifier for the cron job.
   * @param key The specific state key (e.g., 'offset' or 'last_id').
   * @returns The value string or null if no previous checkpoint exists.
   */
  public async get(jobName: string, key: string = 'default'): Promise<string | null> {
    if (!jobName || typeof jobName !== 'string' || jobName.trim() === '') {
      throw new Error(`CronJobCheckpoint.get: 'jobName' must be a valid non-empty string.`);
    }
    if (!key || typeof key !== 'string' || key.trim() === '') {
      throw new Error(`CronJobCheckpoint.get: 'key' must be a valid non-empty string.`);
    }

    // Use a unique namespace in Redis to avoid collisions with other data types.
    const redisKey = `cron:checkpoint:${jobName.trim()}`;

    // Checkpoints are stored as Redis Hashes for multi-key efficiency.
    const data = await this.client.getHashSet(redisKey);
    return data ? (data[key.trim()] ?? null) : null;
  }

  /**
   * Persists a new progress state for a job.
   *
   * @param jobName The unique identifier for the job.
   * @param value The value to be saved (e.g., the last processed database ID). Must be a valid string.
   * @param key The state key within the job's hash.
   */
  public async set(jobName: string, value: string, key: string = 'default'): Promise<void> {
    if (!jobName || typeof jobName !== 'string' || jobName.trim() === '') {
      throw new Error(`CronJobCheckpoint.set: 'jobName' must be a valid non-empty string.`);
    }
    if (!key || typeof key !== 'string' || key.trim() === '') {
      throw new Error(`CronJobCheckpoint.set: 'key' must be a valid non-empty string.`);
    }
    if (value === undefined || value === null) {
      throw new Error(`CronJobCheckpoint.set: 'value' must be a valid string, received ${typeof value}`);
    }

    const redisKey = `cron:checkpoint:${jobName.trim()}`;

    // Atomic update to the hash set in Redis.
    await this.client.updateHashSet(redisKey, { [key.trim()]: String(value) }, this.ttl);
  }

  /**
   * Permanently clears the checkpoint for a job.
   * WHY: Useful when a job completes its entire lifecycle and should start fresh on the next run.
   */
  public async clear(jobName: string): Promise<void> {
    if (!jobName || typeof jobName !== 'string' || jobName.trim() === '') {
      throw new Error(`CronJobCheckpoint.clear: 'jobName' must be a valid non-empty string.`);
    }

    const redisKey = `cron:checkpoint:${jobName.trim()}`;

    // Full key deletion.
    await this.client.deleteHashSet(redisKey);
  }
}
