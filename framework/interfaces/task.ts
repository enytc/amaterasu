// Application imports
import { Context } from '@framework/interfaces/context'; // Import Context type.

/**
 * ITask Interface
 *
 * Defines the contract for a one-off background task.
 * The TaskRunner uses this interface to execute, monitor, and manage the lifecycle of the task.
 */
export interface ITask {
  /**
   * Flag to indicate if the task needs a connection to the primary SQL database.
   * Optimization: Prevents opening DB connections for tasks that don't need them.
   */
  readonly requireDatabase: boolean;

  /**
   * Flag to indicate if the task publishes events to Kafka.
   * Optimization: Prevents connecting the Producer if not needed.
   */
  readonly requireDataStreaming: boolean;

  /**
   * List of Avro schemas this task will use if publishing events.
   * These are registered with the Schema Registry on startup.
   */
  readonly useSchemas: Array<string>;

  /**
   * The business logic function.
   *
   * @param context The application context, enriched with dependencies.
   */
  handler: (context: Context) => Promise<void>;
}
