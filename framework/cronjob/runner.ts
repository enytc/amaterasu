// Application imports
import config from '@config/configuration'; // Import global configuration.
import { captureException, createCronJobCheckIn, flushErrors, markCronJobAsFailed, markCronJobAsSuccess, wrapCronJob } from '@framework/dependencies/error-reporter'; // Sentry integration for monitoring.
import { createMemoryDatabase } from '@framework/dependencies/memory'; // Redis client factory.
import { CronJobCheckpoint } from '@framework/helpers/cronjob-checkpoint'; // Checkpoint helper.
import { formatToServicePath } from '@framework/helpers/format-service-name'; // Helper for service path resolution.
import { IKafkaConsumer } from '@framework/interfaces/consumer'; // Interface for Kafka consumer/publisher.
import { Context } from '@framework/interfaces/context'; // Type definition for the application context.
import { ICronJob } from '@framework/interfaces/cronjob'; // Interface for the CronJob structure.
import { IMemoryDatabase } from '@framework/interfaces/memory'; // Interface for Redis/KV store.
import { createPublisher } from '@framework/kafka/consumer'; // Factory to create Kafka publisher.
import { createDependencies } from '@shared/dependencies'; // Factory to load shared dependencies.

// Module imports
import cron, { NodeCron, ScheduledTask, TaskOptions } from 'node-cron'; // Cron scheduling library.
import path from 'path'; // Node.js path module.

/**
 * CronJobRunner
 *
 * Distributed scheduler for periodic background maintenance.
 *
 * HOW IT WORKS:
 * 1. Leverages 'node-cron' for local scheduling.
 * 2. Implements a Redis-backed "Global Mutex" to prevent concurrent execution across the cluster.
 * 3. Integrates with Sentry Cron for observability and heartbeat monitoring.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **High Availability:** Ensures that even with multiple service replicas, a cron only runs once per tick.
 * 2. **Resilience:** Automatic lock expiration (TTL) prevents "zombie locks" if a pod crashes during execution.
 * 3. **Observability:** Centralizes telemetry for all background jobs, making "silent failures" visible in monitoring.
 */
class CronJobRunner {
  private readonly context: Context; // Application context (logger, db, etc.).
  private readonly lockingDatabase: IMemoryDatabase; // Dedicated Redis client for distributed locking.
  private readonly checkpoint: CronJobCheckpoint; // Checkpoint helper for state persistence.
  private readonly cron: NodeCron; // The (potentially instrumented) cron instance.
  private jobs: ScheduledTask[] = []; // List of active local cron tasks.
  private publisher: IKafkaConsumer | null = null; // Kafka publisher instance (singleton per runner).

  /**
   * Initializes the runner with context.
   *
   * @param context The application context.
   * @param lockingDatabase Dedicated Redis client for distributed locking.
   * @param cron NodeCron instance (instrumented or raw).
   */
  constructor(context: Context, lockingDatabase: IMemoryDatabase, cron: NodeCron) {
    this.context = context;
    this.lockingDatabase = lockingDatabase;
    this.checkpoint = new CronJobCheckpoint(lockingDatabase);
    this.cron = cron;
  }

  /**
   * Schedules a cron job with distributed locking and resource management.
   *
   * @param job The cron job definition.
   */
  public async schedule(job: ICronJob) {
    // Validate the cron syntax to prevent runtime crashes.
    const cronValidation = this.cron.validate(job.schedule);

    if (!cronValidation) {
      const errorMessage = `Invalid cron schedule: ${job.schedule}`;
      this.context.logger.error(errorMessage);
      throw new Error(errorMessage);
    }

    const options: TaskOptions = {
      name: config.core.service.name, // Identify the job in monitors.
      timezone: job.timezone, // Respect organizational timezone requirements.
      noOverlap: job.noOverlap, // Local overlap prevention within this pod.
    };

    // Initialize Kafka Publisher if data streaming is required.
    // WHY: We create it as a singleton per runner to maintain persistent connections and reduce overhead.
    if (job.requireDataStreaming) {
      this.context.logger.info('Initializing Kafka publisher...');
      this.publisher = await createPublisher(this.context);

      // Register Avro schemas for schema registry compliance.
      await this.publisher.registerSchemas(job.useSchemas);

      // Connect to the cluster.
      await this.publisher.connectPublisher();
      this.context.logger.info('Kafka publisher connected');
    }

    /**
     * Local Handler Wrapper
     * Manages distributed locking and observability for every tick.
     */
    const jobHandler = async () => {
      // Enrich logger for traceability.
      this.context.logger = this.context.logger.child({
        cron_job_name: job.constructor.name,
        cron_job_schedule: job.schedule,
        cron_job_timezone: job.timezone,
        cron_job_no_overlap: job.noOverlap,
      });

      // Distributed Locking Strategy:
      // USAGE: Uses a dedicated Redis DB to ensure exactly-once execution across horizontal replicas.
      const lockKey = `cron:lock:${job.constructor.name}`;
      const lockTTL = 30 * 60; // 30 minutes safe margin before auto-release.

      try {
        // Attempt to acquire lock (SET NX).
        const acquired = await this.lockingDatabase.getConnection().set(lockKey, 'locked', {
          NX: true,
          EX: lockTTL,
        });

        if (!acquired) {
          this.context.logger.info('Job skipped: Lock held by another instance.');
          return;
        }
      } catch (error) {
        // FAIL-SAFE: If the locking database is down, we skip the job to prevent potential duplicate processing disasters.
        this.context.logger.error(error, 'Failed to acquire distributed lock. Skipping job for safety.');
        return;
      }

      this.context.logger.info('Lock acquired. Running job...');

      // Notify Sentry: Start job session.
      const checkInId = createCronJobCheckIn(job.constructor.name);

      try {
        // Execute domain logic.
        await job.handler({
          ...this.context,
          dataStreaming: this.publisher || undefined,
          cronJobCheckpoint: this.checkpoint,
        });

        // Notify Sentry: Successful completion.
        markCronJobAsSuccess(job.constructor.name, checkInId);
        this.context.logger.info('Job completed successfully');
      } catch (error) {
        this.context.logger.error(error, 'An error occurred inside the job');

        // Notify Sentry: Execution failure.
        markCronJobAsFailed(job.constructor.name, checkInId);

        // Capture rich telemetry for the failure.
        const errorID = captureException(error, {
          transactionName: `Cronjob: ${job.constructor.name}`,
          tags: {
            cron_job: job.constructor.name, // HOW: Adds a tag for the cron job name. WHY: To allow filtering and searching for errors related to specific jobs in Sentry.
            schedule: job.schedule, // HOW: Adds a tag for the cron job schedule. WHY: To provide additional context about the job's configuration.
          },
          contexts: {
            'Execution Details': {
              whatsHappening: 'The node-cron execution wrapper caught an exception either because the job handler crashed or the distributed Redis locking mechanism failed.',
              expectedOutcome:
                'The scheduled cron job should have successfully acquired the distributed lock, fully executed its background batch logic, explicitly reported a success check-in back to Sentry, and gracefully released the lock.',
              possibleCauses: '1. The background job logic threw an unhandled error. 2. Redis connection failed. 3. Database timeout.',
            },
          },
          extra: {
            lockKey, // HOW: Includes the lock key in the metadata. WHY: Helps identify which job's lock failed.
            hasCheckInId: !!checkInId, // HOW: Boolean flag for check-in existence. WHY: Confirms if Sentry session was active.
          },
        });
        this.context.logger.error({ error_id: errorID }, 'Error sent to error reporter');
      } finally {
        // Lock Release: Always attempt to release even if execution failed.
        // If release fails, TTL will eventually clear it.
        try {
          await this.lockingDatabase.getConnection().del(lockKey);
          this.context.logger.debug('Distributed lock released');
        } catch (releaseError) {
          this.context.logger.warn(releaseError, 'Failed to release distributed lock');
        }
      }
    };

    // Instantiate schedule via node-cron.
    const scheduledJob = this.cron.schedule(job.schedule, jobHandler, options);
    this.jobs.push(scheduledJob);

    this.context.logger.info(`Job scheduled with schedule: ${job.schedule}`);
    this.context.logger.debug({ options: { timezone: options.timezone, noOverlap: options.noOverlap } }, 'Cron job advanced options');
  }

  /**
   * Starts all scheduled local tasks.
   */
  public startAll(): void {
    this.jobs.forEach((job) => {
      try {
        job.start();
      } catch (error) {
        this.context.logger.error(error, 'Error starting job');
      }
    });

    this.context.logger.info('All cron jobs started');
  }

  /**
   * Stops all tasks and releases network resources.
   */
  public async stopAll(): Promise<void> {
    this.jobs.forEach((job) => {
      job.stop();
    });

    if (this.publisher) {
      await this.publisher.disconnectPublisher();
      this.context.logger.info('Kafka publisher disconnected');
    }

    this.context.logger.info('All cron jobs stopped');
  }
}

/**
 * createCronJobRunner Factory
 *
 * Bootstraps the runner by dynamically loading the target job and initializing dependencies.
 *
 * HOW IT WORKS:
 * 1. Resolves the job class file based on the service name.
 * 2. Connects to mandatory and job-requested databases.
 * 3. Wraps the scheduler in Sentry instrumentation.
 * 4. Configures process-level signal listeners for graceful shutdown.
 */
export const createCronJobRunner = async (context: Context): Promise<CronJobRunner> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading cron job...');

  // Dynamically load the cron job class.
  const CronJob = await import(path.join(process.cwd(), servicePath));
  const cronJob: ICronJob = new CronJob.default();

  context.logger.info(`Cron job ${cronJob.constructor.name} loaded successfully`);

  // Initialize shared system dependencies.
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Connect to Prisma if required.
  if (cronJob.requireDatabase) {
    await context.database?.connect();
  }

  // Connect to Redis for distributed locking.
  const lockingDatabase = createMemoryDatabase(context, config.data.redis.cronjobs);
  await lockingDatabase.connect();

  // Connect to Redis for job state management (checkpointing).
  let memoryDatabase: IMemoryDatabase | undefined;
  if (cronJob.requireMemoryDatabase) {
    const dbName = cronJob.memoryDatabaseName;

    if (!dbName) {
      throw new Error(`CronJob ${cronJob.constructor.name} requires a memory database but memoryDatabaseName is not defined.`);
    }

    memoryDatabase = createMemoryDatabase(context, config.data.redis[dbName as keyof typeof config.data.redis]);
    await memoryDatabase.connect();

    context = { ...context, memoryDatabase };
  }

  // Instrument node-cron with Sentry.
  const cronWithCheckIn = wrapCronJob(cron);

  const cronJobRunner = new CronJobRunner(context, lockingDatabase, cronWithCheckIn);

  // Schedule the specific job.
  await cronJobRunner.schedule(cronJob);

  /**
   * Graceful Shutdown Handler
   * WHY: Prevents data corruption by allowing current batch items to potentially finish or release locks.
   */
  const gracefulShutdown = async () => {
    context.logger.info('Shutting down CronJob runner gracefully...');

    try {
      await cronJobRunner.stopAll();
      await lockingDatabase.disconnect();
      if (memoryDatabase) {
        await memoryDatabase.disconnect();
      }
      if (cronJob.requireDatabase) {
        await context.database?.disconnect();
      }
      await deps.close();
      await flushErrors(); // Ensure Sentry events are sent.

      context.logger.info('CronJob runner shutdown complete');
    } catch (error) {
      context.logger.error(error, 'Error while stopping jobs');
    }

    process.exit(0);
  };

  // Register OS listeners.
  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return cronJobRunner;
};
