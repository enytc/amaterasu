// Application imports
import config from '@config/configuration'; // Import global configuration.
import { captureException, flushErrors } from '@framework/dependencies/error-reporter'; // Sentry integration for monitoring.
import { formatToServicePath } from '@framework/helpers/format-service-name'; // Helper for service path resolution.
import { IKafkaConsumer } from '@framework/interfaces/consumer'; // Interface for Kafka consumer/publisher.
import { Context } from '@framework/interfaces/context'; // Type definition for the application context.
import { ITask } from '@framework/interfaces/task'; // Interface for the Task structure.
import { createPublisher } from '@framework/kafka/consumer'; // Factory to create Kafka publisher.
import { createDependencies } from '@shared/dependencies'; // Factory to load shared dependencies.

// Module imports
import path from 'path'; // Node.js path module.

/**
 * TaskRunner
 *
 * Orchestrator for "One-and-Done" administrative and migration tasks.
 *
 * HOW IT WORKS:
 * 1. Dynamically loads a task implementation based on the service name.
 * 2. Initializes required system dependencies (DB, Kafka).
 * 3. Executes the task handler and ensures clean resource disposal (SIGINT/SIGTERM).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Isolation:** Provides a clean sandbox for one-off operations without the overhead of a full API server.
 * 2. **Automation:** Standardizes the bootstrap process for CLI-driven maintenance tasks.
 */
class TaskRunner {
  private readonly context: Context; // Application context (logger, db, etc.).
  private publisher: IKafkaConsumer | null = null; // Kafka publisher instance (singleton per runner).

  /**
   * Initializes the runner with context.
   *
   * @param context The application context containing dependencies.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * Executes the task with necessary resource management.
   *
   * @param task The task definition implementing ITask.
   */
  public async run(task: ITask) {
    // Initialize Kafka Publisher if data streaming is required.
    // We create it once and reuse it to avoid connection churn.
    if (task.requireDataStreaming) {
      this.context.logger.info('Initializing Kafka publisher...');
      this.publisher = await createPublisher(this.context);

      await this.publisher.registerSchemas(task.useSchemas);

      await this.publisher.connectPublisher();
      this.context.logger.info('Kafka publisher connected');
    }

    // Enrich logger with task-specific metadata for traceability.
    this.context.logger = this.context.logger.child({
      task_name: task.constructor.name,
    });

    this.context.logger.info('Running task...');

    try {
      // Execute the actual business logic.
      // Inject the (potentially reused) publisher into the context.
      await task.handler({ ...this.context, dataStreaming: this.publisher || undefined });

      this.context.logger.info('Task completed successfully');
    } catch (error) {
      // Handle failures.
      this.context.logger.error(error, 'An error occurred inside the task');

      const errorID = captureException(error, {
        transactionName: `Task: ${task.constructor.name}`,
        tags: {
          task_name: task.constructor.name,
        },
        contexts: {
          'Execution Details': {
            whatsHappening: 'The task runner caught an exception during the run() method of an isolated business logic task just before forcing a process exit(1).',
            expectedOutcome:
              'The task should have initialized its publisher, executed the main handler business logic successfully without crashing, gracefully disconnected any initialized Kafka publishers, and exited cleanly with a status code 0.',
            possibleCauses:
              '1. Unhandled domain exception within the task.handler() method. 2. Kafka publisher failed to connect or register schemas. 3. Required database failed to connect or time out during execution.',
          },
        },
        extra: {
          hasPublisher: !!this.publisher,
        },
      });
      this.context.logger.error({ error_id: errorID }, 'Error sent to error reporter');

      // Re-throw to ensure the main process catches it and exits with non-zero status.
      throw error;
    } finally {
      // Gracefully disconnect the Kafka publisher if it exists.
      if (this.publisher) {
        await this.publisher.disconnectPublisher();
        this.context.logger.info('Kafka publisher disconnected');
      }
    }
  }
}

/**
 * Factory to create and bootstrap the TaskRunner.
 * Handles dependency injection and dynamic loading of the task implementation.
 *
 * @param context The base application context.
 */
export const createTaskRunner = async (context: Context): Promise<TaskRunner> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading task...');

  // Dynamically load the task class based on service name convention.
  const Task = await import(path.join(process.cwd(), servicePath));
  const task = new Task.default();

  context.logger.info(`Task ${task.constructor.name} loaded successfully`);

  // Initialize shared dependencies (DB, etc.).
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Connect to Primary Database if required.
  if (task.requireDatabase) {
    await context.database?.connect();
  }

  const taskRunner = new TaskRunner(context);

  // Define graceful shutdown logic.
  const gracefulShutdown = async () => {
    context.logger.info('Shutting down Task runner gracefully...');

    try {
      if (task.requireDatabase) {
        await context.database?.disconnect(); // Close DB.
      }
      await deps.close(); // Close other deps.
      await flushErrors(); // Flush Sentry.

      context.logger.info('Task runner shutdown complete');
    } catch (error) {
      context.logger.error(error, 'Error while stopping task');
    }

    process.exit(0);
  };

  // Listen for termination signals.
  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  // Start the execution.
  try {
    // Artificial delay to allow infrastructure (DB, Kafka, etc.) to stabilize.
    // Critical for first-time deployments or cold starts where dependencies might be warming up.
    context.logger.info('Waiting 10 seconds for dependencies to stabilize...');
    await new Promise((resolve) => setTimeout(resolve, 10000));
    context.logger.info('Wait complete. Executing task...');

    await taskRunner.run(task);

    // After success, initiate graceful shutdown.
    await gracefulShutdown();
  } catch {
    // If the task failed, ensure we still flush errors but exit with 1.
    await flushErrors();
    process.exit(1);
  }

  return taskRunner;
};
