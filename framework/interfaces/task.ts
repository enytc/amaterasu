// Application imports
import { Context } from '@framework/interfaces/context'; // Import the application context to provide dependency injection to the background task handler.

/**
 * ITask Interface
 *
 * Defines the contract for a one-off, non-recurring background task (Job).
 *
 * HOW IT WORKS:
 * 1. The `TaskRunner` loads implementations of this interface for one-time executions (e.g., migrations, cleanup scripts).
 * 2. It checks the `requireDatabase` and `requireDataStreaming` flags to prepare the necessary connections.
 * 3. The `handler` is executed within a managed lifecycle (start/stop/log).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Resource Efficiency:** Tasks can be extremely lightweight if they don't involve the database or Kafka.
 * 2. **Operational Safety:** Centralizes task execution logic, ensuring that even scripts have proper logging, error handling, and timeout management.
 * 3. **Development Experience:** Provides a standardized way to write internal tools and maintenance scripts within the main types and patterns of the repo.
 */
export interface ITask {
  /**
   * Flag to indicate if the task needs a connection to the primary SQL database.
   * WHY: Optimization: Prevents the overhead of spinning up DB pools for purely computational tasks (e.g., log parsing).
   */
  readonly requireDatabase: boolean;

  /**
   * Flag to indicate if the task publishes events to Kafka.
   * WHY: Optimization: Avoids the latency and resource consumption of the Kafka Producer if not needed.
   */
  readonly requireDataStreaming: boolean;

  /**
   * List of Avro schemas this task will use if publishing events.
   * WHY: Ensures all required Kafka contracts are pre-loaded into the Registry before task start.
   */
  readonly useSchemas: Array<string>;

  /**
   * The core business logic for the task.
   *
   * @param context The application context, enriched with dependencies based on the `require*` flags.
   * WHY: Isolates the specific task logic from the environment setup and teardown logic.
   */
  handler: (context: Context) => Promise<void>;
}
