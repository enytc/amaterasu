// Application imports
import { IConfiguration } from '@config/configuration'; // Import the global configuration interface to access shared settings (DB, Redis, etc.).
import { Context } from '@framework/interfaces/context'; // Import the application context to provide dependency injection to the job handler.

/**
 * ICronJob Interface
 *
 * Defines the formal contract for a scheduled task (Cron Job) within the ecosystem.
 *
 * HOW IT WORKS:
 * 1. The `CronJobRunner` discovers all classes implementing this interface.
 * 2. It uses the `schedule` and `timezone` properties to register the task with a scheduler.
 * 3. Before execution, the runner checks for distributed locks if `noOverlap` is true.
 * 4. The `handler` is executed with a pre-configured `Context` containing required dependencies.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Resource Optimization:** The `require*` flags prevent unnecessary connectivity overhead (DB, Kafka, Redis) for simple tasks.
 * 2. **Distributed Safety:** By combining `noOverlap` with external runners, we ensure that long-running tasks don't collide across multiple replicas.
 * 3. **Observability:** Centralizing the cron contract allows the runner to automatically log telemetries like duration and success/failure rates.
 */
export interface ICronJob {
  /**
   * The cron schedule expression (e.g., '0 * * * *').
   * WHY: Standardizes task frequency using a well-known, flexible syntax.
   */
  readonly schedule: string;

  /**
   * The timezone for the schedule (e.g., 'UTC', 'America/New_York').
   * WHY: Ensures consistent execution times regardless of the server's local clock configuration.
   */
  readonly timezone: string;

  /**
   * Local concurrency control.
   * WHY: Prevents a new execution within the same process if the previous one is still running, protecting against memory leaks or race conditions.
   */
  readonly noOverlap: boolean;

  /**
   * Flag to indicate if the job needs a connection to the primary SQL database.
   * WHY: Optimization: Prevents opening expensive DB connection pools for purely computational or external-API jobs.
   */
  readonly requireDatabase: boolean;

  /**
   * Flag to indicate if the job publishes events to Kafka.
   * WHY: Optimization: Prevents connecting the Producer if the job has no downstream event emission.
   */
  readonly requireDataStreaming: boolean;

  /**
   * Flag to indicate if the job needs a connection to the memory database (Redis).
   * WHY: Optimization: Prevents opening Redis connections for jobs that don't need them.
   */
  readonly requireMemoryDatabase: boolean;

  /**
   * List of Avro schemas this job will use if publishing events.
   * WHY: Ensures all required data contracts are pre-registered with the Schema Registry on startup.
   */
  readonly useSchemas: Array<string>;

  /**
   * The name of the MemoryDatabase (Redis) database to connect to.
   * WHY: Allows targeting specific Redis instances/databases based on the job's requirements (e.g., cache vs queue).
   */
  readonly memoryDatabaseName: keyof IConfiguration['data']['redis'];

  /**
   * The core business logic function.
   * WHY: Isolates the specific task logic from the scheduling and infrastructure management logic.
   * @param context The application context, enriched with the dependencies specified by the `require*` flags.
   */
  handler: (context: Context) => Promise<void>;
}
