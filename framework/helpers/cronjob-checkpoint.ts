import { IMemoryDatabase } from '@framework/interfaces/memory';

/**
 * CronJobCheckpoint Class
 *
 * Provides a mechanism for long-running cron jobs to save their progress state.
 * This enables graceful recovery from crashes or restarts by allowing jobs to
 * resume processing from the last successful checkpoint (e.g., last processed ID).
 */
export class CronJobCheckpoint {
  private readonly client: IMemoryDatabase;
  private readonly ttl: number;

  /**
   * @param client The Redis client (usually the locking database).
   * @param ttl Time-to-live for checkpoints in seconds. Defaults to 7 days (604800s).
   */
  constructor(client: IMemoryDatabase, ttl: number = 604800) {
    this.client = client;
    this.ttl = ttl;
  }

  /**
   * Retrieves the last saved checkpoint for a specific job.
   * @param jobName The unique name of the cron job.
   * @param key The specific state key (e.g., 'last_id', 'page').
   * @returns The saved value or null if not found.
   */
  public async get(jobName: string, key: string = 'default'): Promise<string | null> {
    const redisKey = `cron:checkpoint:${jobName}`;
    const data = await this.client.getHashSet(redisKey);
    return data ? data[key] : null;
  }

  /**
   * Saves the current progress state.
   * @param jobName The unique name of the cron job.
   * @param value The value to save (e.g., the last processed ID).
   * @param key The specific state key (default: 'default').
   */
  public async set(jobName: string, value: string, key: string = 'default'): Promise<void> {
    const redisKey = `cron:checkpoint:${jobName}`;
    await this.client.updateHashSet(redisKey, { [key]: value }, this.ttl);
  }

  /**
   * Clears the checkpoint for a specific job.
   * Useful when a full processing cycle is complete and should restart from scratch next time.
   * @param jobName The unique name of the cron job.
   */
  public async clear(jobName: string): Promise<void> {
    const redisKey = `cron:checkpoint:${jobName}`;
    await this.client.deleteHashSet(redisKey);
  }
}
