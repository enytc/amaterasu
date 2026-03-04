// Application imports
import { IConfiguration } from '@config/configuration';
import { Context } from '@framework/interfaces/context';

/**
 * ICronJob Interface
 *
 * Defines the contract for a scheduled task (Cron Job).
 * The CronJobRunner uses this interface to schedule, lock, and execute the job.
 */
export interface ICronJob {
  /**
   * The cron schedule expression (e.g., '0 * * * *').
   * Supports standard cron syntax (seconds optional depending on lib, usually standard 5/6 fields).
   */
  readonly schedule: string;

  /**
   * The timezone for the schedule (e.g., 'UTC', 'America/New_York').
   */
  readonly timezone: string;

  /**
   * Local concurrency control.
   * If true, prevents a new execution *within the same process* if the previous one is still running.
   * Note: Distributed locking is handled separately by the Runner.
   */
  readonly noOverlap: boolean;

  /**
   * Flag to indicate if the job needs a connection to the primary SQL database.
   * Optimization: Prevents opening DB connections for jobs that don't need them.
   */
  readonly requireDatabase: boolean;

  /**
   * Flag to indicate if the job publishes events to Kafka.
   * Optimization: Prevents connecting the Producer if not needed.
   */
  readonly requireDataStreaming: boolean;

  /**
   * Flag to indicate if the job needs a connection to the memory database (Redis).
   * Optimization: Prevents opening Redis connections for jobs that don't need them.
   * Defaults to false.
   */
  readonly requireMemoryDatabase: boolean;

  /**
   * List of Avro schemas this job will use if publishing events.
   * These are registered with the Schema Registry on startup.
   */
  readonly useSchemas: Array<string>;

  /**
   * The name of the MemoryDatabase (Redis) database to connect to.
   * Must be one of the keys defined in config.data.redis.
   * Required if requireMemoryDatabase is true.
   */
  readonly memoryDatabaseName: keyof IConfiguration['data']['redis'];

  /**
   * The business logic function.
   * @param context The application context, enriched with dependencies.
   */
  handler: (context: Context) => Promise<void>;
}
