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
 * CronJobRunner Class
 * Manages the scheduling, execution, and lifecycle of cron jobs.
 * Implements distributed locking for hyper-scale environments (K8s) and lifecycle management.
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
   * @param context The application context containing dependencies like MemoryDatabase.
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
   * @param job The cron job definition implementing ICronJob.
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
      name: config.core.service.name, // Identify the job in Sentry/Logs.
      timezone: job.timezone, // Respect timezone (e.g. UTC).
      noOverlap: job.noOverlap, // Prevent local overlap within this process.
    };

    // Initialize Kafka Publisher if data streaming is required.
    // We create it once and reuse it to avoid connection churn.
    if (job.requireDataStreaming) {
      this.context.logger.info('Initializing Kafka publisher...');
      this.publisher = await createPublisher(this.context);

      await this.publisher.registerSchemas(job.useSchemas);

      await this.publisher.connectPublisher();
      this.context.logger.info('Kafka publisher connected');
    }

    /**
     * The core handler wrapper.
     * Manages distributed locking, error reporting, and context injection.
     */
    const jobHandler = async () => {
      // Enrich logger with job-specific metadata for traceability.
      this.context.logger = this.context.logger.child({
        cron_job_name: job.constructor.name,
        cron_job_schedule: job.schedule,
        cron_job_timezone: job.timezone,
        cron_job_no_overlap: job.noOverlap,
      });

      // Distributed Locking Strategy:
      // In a clustered environment (e.g., Kubernetes), multiple pods run this scheduler.
      // We use Redis (dedicated lockingDatabase) to ensure ONLY ONE instance executes the job per schedule tick.
      const lockKey = `cron:lock:${job.constructor.name}`;
      const lockTTL = 30 * 60; // 30 minutes TTL. Prevents deadlocks if the instance crashes mid-job.

      try {
        // Attempt to acquire lock: SET NX (Not Exists) with Expiration.
        // Returns 'OK' if acquired, null if already locked.
        const acquired = await this.lockingDatabase.getConnection().set(lockKey, 'locked', {
          NX: true,
          EX: lockTTL,
        });

        if (!acquired) {
          this.context.logger.info('Job skipped: Lock held by another instance.');
          return; // Exit silently; another instance is handling it.
        }
      } catch (error) {
        this.context.logger.error(error, 'Failed to acquire distributed lock. Skipping job for safety.');
        return; // Fail safe: If Redis is down, we skip to avoid potential duplicate processing catastrophe.
      }

      this.context.logger.info('Lock acquired. Running job...');

      // Notify Sentry: "Check-in" started.
      const checkInId = createCronJobCheckIn(job.constructor.name);

      try {
        // Execute the actual business logic.
        // Inject the (potentially reused) publisher and the checkpoint helper into the context.
        await job.handler({
          ...this.context,
          dataStreaming: this.publisher || undefined,
          cronJobCheckpoint: this.checkpoint,
        });

        // Notify Sentry: Job success.
        markCronJobAsSuccess(job.constructor.name, checkInId);
        this.context.logger.info('Job completed successfully');
      } catch (error) {
        // Handle failures.
        this.context.logger.error(error, 'An error occurred inside the job');

        // Notify Sentry: Job failed.
        markCronJobAsFailed(job.constructor.name, checkInId);

        const errorID = captureException(error, {
          transactionName: `Cronjob: ${job.constructor.name}`,
          tags: {
            cron_job: job.constructor.name,
            schedule: job.schedule,
          },
          contexts: {
            'Execution Details': {
              whatsHappening: 'The node-cron execution wrapper caught an exception either because the job handler crashed or the distributed Redis locking mechanism failed.',
              expectedOutcome:
                'The scheduled cron job should have successfully acquired the distributed lock, fully executed its background batch logic (e.g., pruning databases, sending emails), explicitly reported a success check-in back to Sentry, and gracefully released the lock.',
              possibleCauses:
                '1. The background job logic threw an unhandled error. 2. Redis connection failed preventing distributed lock acquisition or release. 3. Database timeout during a long-running batch query.',
            },
          },
          extra: {
            lockKey,
            hasCheckInId: !!checkInId,
          },
        });
        this.context.logger.error({ error_id: errorID }, 'Error sent to error reporter');
      } finally {
        // Lock Release Strategy:
        // We explicitly release the lock to allow the next scheduled run to proceed.
        // Note: In extremely frequent schedules (< execution time), local 'noOverlap' handles overlap.
        try {
          await this.lockingDatabase.getConnection().del(lockKey);
          this.context.logger.debug('Distributed lock released');
        } catch (releaseError) {
          // Non-critical error: TTL will eventually clear it.
          this.context.logger.warn(releaseError, 'Failed to release distributed lock');
        }
      }
    };

    // Schedule the wrapped handler with node-cron.
    const scheduledJob = this.cron.schedule(job.schedule, jobHandler, options);
    this.jobs.push(scheduledJob);

    this.context.logger.info(`Job scheduled with schedule: ${job.schedule}`);
    this.context.logger.debug({ options: { timezone: options.timezone, noOverlap: options.noOverlap } }, 'Cron job advanced options');
  }

  /**
   * Starts all scheduled local cron tasks.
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
   * Stops all local tasks and cleans up resources.
   */
  public async stopAll(): Promise<void> {
    this.jobs.forEach((job) => {
      job.stop();
    });

    // Gracefully disconnect the Kafka publisher if it exists.
    if (this.publisher) {
      await this.publisher.disconnectPublisher();
      this.context.logger.info('Kafka publisher disconnected');
    }

    this.context.logger.info('All cron jobs stopped');
  }
}

/**
 * Factory to create and bootstrap the CronJobRunner.
 * Handles dependency injection and lifecycle hooks.
 * @param context The base application context.
 */
export const createCronJobRunner = async (context: Context): Promise<CronJobRunner> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading cron job...');

  // Dynamically load the cron job class based on service name convention.
  const CronJob = await import(path.join(process.cwd(), servicePath));
  const cronJob: ICronJob = new CronJob.default();

  context.logger.info(`Cron job ${cronJob.constructor.name} loaded successfully`);

  // Initialize shared dependencies (DB, etc.).
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Connect to Primary Database if required.
  if (cronJob.requireDatabase) {
    await context.database?.connect();
  }

  // Connect to Redis/Dragonfly for Distributed Locking.
  // We use the dedicated 'cronjobs' DB to isolate locking keys from other traffic.
  // This is critical for the runner itself to prevent duplicate execution across replicas.
  const lockingDatabase = createMemoryDatabase(context, config.data.redis.cronjobs);
  await lockingDatabase.connect();

  // Connect to Redis/Dragonfly for Business Logic.
  // We use the database specified by the job to allow isolation or shared state.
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

  // Wrap cron with Sentry instrumentation ONLY when creating an actual runner instance.
  // WHY: This prevents "Skipping Sentry Cron instrumentation" debug logs from appearing
  // in services that do not actually run cron jobs (but import the runner module).
  const cronWithCheckIn = wrapCronJob(cron);

  const cronJobRunner = new CronJobRunner(context, lockingDatabase, cronWithCheckIn);

  // Schedule the job.
  await cronJobRunner.schedule(cronJob);

  // Define graceful shutdown logic.
  const gracefulShutdown = async () => {
    context.logger.info('Shutting down CronJob runner gracefully...');

    try {
      await cronJobRunner.stopAll(); // Stop jobs and Kafka.
      await lockingDatabase.disconnect(); // Close locking Redis.
      if (memoryDatabase) {
        await memoryDatabase.disconnect(); // Close business logic Redis.
      }
      if (cronJob.requireDatabase) {
        await context.database?.disconnect(); // Close DB.
      }
      await deps.close(); // Close other deps.
      await flushErrors(); // Flush Sentry.

      context.logger.info('CronJob runner shutdown complete');
    } catch (error) {
      context.logger.error(error, 'Error while stopping jobs');
    }

    process.exit(0);
  };

  // Listen for termination signals.
  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return cronJobRunner;
};
