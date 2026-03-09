/**
 * @file runner.ts
 * @description The Mission-Critical Distributed CronJob Orchestrator.
 *
 * This runner coordinates scheduled background maintenance tasks (archival, billing, pruning)
 * across horizontal Kubernetes replicas. It enforces single-execution boundaries using
 * distributed Redis Mutex locks, integrates with Sentry for telemetry, and strictly manages
 * the startup and teardown of dependent infrastructure (Kafka, Postgres).
 *
 * WHAT IT SOLVES:
 * - Race Conditions: Prevents 10 pods from running the same "Daily Billing" job simultaneously via Redis SET NX.
 * - Zombie Locks: Utilizes strict TTLs on locks to ensure a crashed pod doesn't permanently freeze a schedule.
 * - Resource Management: Dynamically mounts only the required databases and message buses as defined by the job.
 * - Observability: Provides deep Sentry check-in context, tracking execution durations and crash telemetry.
 */

// Application imports
// Config provides dynamic connection strings, namespaces, and node identifying metadata.
import config from '@config/configuration';
// Sentry wrapper providing explicit CRON observability. Tracks heartbeats, durations, and deep stack traces.
import { captureException, createCronJobCheckIn, flushErrors, markCronJobAsFailed, markCronJobAsSuccess, wrapCronJob } from '@framework/dependencies/error-reporter';
// Standardized Redis interface manager for building and connecting robust Memory Databases.
import { createMemoryDatabase } from '@framework/dependencies/memory';
// Centralized checkpoint utility used by jobs to resume massive iterations (like SCANs) across crashes.
import { CronJobCheckpoint } from '@framework/helpers/cronjob-checkpoint';
// Reflective utility that dynamically maps 'SERVICE_NAME' environment variables to physical directory paths.
import { formatToServicePath } from '@framework/helpers/format-service-name';
// Abstraction guaranteeing that the underlying message stream meets core framework compliance.
import { IKafkaConsumer } from '@framework/interfaces/consumer';
// The immutable Request Context object flowing through the entire lifecycle of a schedule tick.
import { Context } from '@framework/interfaces/context';
// Type enforcing the explicit contract every single CronJob implementation must respect.
import { ICronJob } from '@framework/interfaces/cronjob';
// Type structure for interactions with the underlying Redis caching cluster.
import { IMemoryDatabase } from '@framework/interfaces/memory';
// Specifically instantiates a Kafka client locked strictly to Producer (emission) capabilities.
import { createPublisher } from '@framework/kafka/consumer';
// Injects domain-level repositories and shared internal clients cleanly into the Context.
import { createDependencies } from '@shared/dependencies';

// Module imports
// The underlying schedule execution engine.
import cron, { NodeCron, ScheduledTask, TaskOptions } from 'node-cron';
// Node module to resolve dynamic execution paths regardless of OS.
import path from 'path';
// Crypto for generating secure mutex lock identities.
import { randomUUID } from 'crypto';

/**
 * CronJobRunner
 *
 * Implements the state machine for registering, locking, running, and releasing local and distributed schedules.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** The underlying `node-cron` library has zero native support for distributed locking.
 *    This class intercepts the schedule execution boundary to artificially inject the Redis lock.
 * 2. **Telemetry Enforcement:** Sentry natively supports crons, but requires precise `CheckIn` IDs.
 *    This class guarantees check-ins are explicitly opened, closed, or marked failed.
 */
export class CronJobRunner {
  private readonly context: Context; // Framework dependency injection wrapper.
  private readonly lockingDatabase: IMemoryDatabase; // Redis connection exclusively utilized for Mutex constraints.
  private readonly checkpoint: CronJobCheckpoint; // Checkpointing API provided to jobs.
  private readonly cron: NodeCron; // The active scheduling engine.
  private jobs: ScheduledTask[] = []; // Live registry of all executing local timelines.
  private publisher: IKafkaConsumer | null = null; // Lazy-loaded singleton Kafka connection.
  private isShuttingDown = false; // Internal flag to safely block new executions during teardown.
  private activeExecutions = 0; // State tracker to strictly await running jobs during graceful shutdown.

  /**
   * constructor
   */
  constructor(context: Context, lockingDatabase: IMemoryDatabase, cron: NodeCron) {
    this.context = context;
    this.lockingDatabase = lockingDatabase;
    this.checkpoint = new CronJobCheckpoint(lockingDatabase);
    this.cron = cron;
  }

  /**
   * initializeDataStreaming
   *
   * Dynamically loads the Kafka Producer if the specific job declares `requireDataStreaming: true`.
   *
   * WHY IT IS ISOLATED:
   * Decouples the inherently heavy TCP connection mapping from the main logic flow. Keeps memory low
   * for jobs that strictly perform SQL sweeps without emitting downstream events.
   */
  private async initializeDataStreaming(job: ICronJob): Promise<void> {
    if (!job.requireDataStreaming) return;

    // GUARANTEE SINGLETON: Prevent redundant Kafka initialization if multiple jobs share a runner.
    if (this.publisher) {
      return;
    }

    this.context.logger.info('Initializing Kafka publisher for CronJob emissions...');
    this.publisher = await createPublisher(this.context);

    // WHY: Priming schemas before the first job execution significantly prevents timeout cascades on initial bursts.
    if (job.useSchemas && job.useSchemas.length > 0) {
      this.context.logger.info('Pre-registering Avro schemas...');
      await this.publisher.registerSchemas(job.useSchemas);
    }

    await this.publisher.connectPublisher();
    this.context.logger.info('Kafka publisher formally connected and ready for CronJob usage');
  }

  /**
   * executeJob
   *
   * The explicit execution boundary inside the lock.
   *
   * WHAT IT PROTECTS FROM:
   * Wraps the domain logic (`await job.handler`) in strict try/catch bindings. Even if the domain logic
   * aggressively throws native unhandled promises, this wrapper traps them to ensure Sentry metrics record
   * a precise failure state, preventing silent unmonitored drop-outs.
   */
  private async executeJob(job: ICronJob, checkInId: string, lockKey: string): Promise<void> {
    try {
      // Pass execution control entirely to the domain layer.
      await job.handler({
        ...this.context,
        dataStreaming: this.publisher || undefined,
        cronJobCheckpoint: this.checkpoint,
      });

      markCronJobAsSuccess(job.constructor.name, checkInId);
      this.context.logger.info('CronJob execution completed flawlessly.');
    } catch (error) {
      this.context.logger.error(error, 'Catastrophic error occurred within the CronJob domain logic boundary.');

      markCronJobAsFailed(job.constructor.name, checkInId);

      const errorID = captureException(error, {
        transactionName: `Cronjob: ${job.constructor.name}`,
        tags: {
          cron_job: job.constructor.name,
          schedule: job.schedule,
        },
        contexts: {
          'Execution Details': {
            whatsHappening: 'The scheduled cron job handler crashed mid-execution.',
            expectedOutcome: 'The domain handler should execute flawlessly, persisting state and yielding cleanly.',
            possibleCauses: '1. Domain logic unhandled exception. 2. Kafka/Redis/Postgres timeouts.',
          },
        },
        extra: {
          lockKey,
          hasCheckInId: !!checkInId,
        },
      });

      this.context.logger.error({ error_id: errorID }, 'Cron failure explicitly registered with Error Reporter');
    }
  }

  /**
   * schedule
   *
   * Orchestrates the scheduling of a specific job with distributed locking.
   *
   * HOW IT WORKS:
   * 1. Validates the native cron syntax to prevent runtime string parsing crashes.
   * 2. Initializes the Kafka Stream (if required by the job contract).
   * 3. Wraps the execution block within a strict `SET NX` Redis mutex loop.
   */
  public async schedule(job: ICronJob): Promise<void> {
    const isValidCron = this.cron.validate(job.schedule);
    if (!isValidCron) {
      const errorMessage = `CRITICAL FAILURE: Invalid cron schedule format detected: [${job.schedule}]`;
      this.context.logger.error(errorMessage);
      throw new Error(errorMessage);
    }

    const options: TaskOptions = {
      name: config.core.service.name,
      timezone: job.timezone,
      noOverlap: job.noOverlap,
    };

    await this.initializeDataStreaming(job);

    /**
     * Job Execution Tick
     * This closure represents a single execution of the scheduled event (e.g. exactly 11 PM).
     */
    const jobHandler = async () => {
      // STATE ENFORCEMENT: Immediately track the execution tick to prevent the pod from tearing down mid-flight.
      // WHY: If we don't increment this before the first 'await', a SIGTERM could trigger stopAll(), see 0 active executions,
      // and forcefully destroy the database connections right while we are negotiating the Mutex.
      this.activeExecutions++;

      try {
        // SHUTDOWN GUARD: Do not attempt to acquire locks or run logic if the pod is being evicted.
        if (this.isShuttingDown) {
          this.context.logger.warn(`Skipping schedule tick for ${job.constructor.name} due to active shutdown signal.`);
          return;
        }

        this.context.logger = this.context.logger.child({
          cron_job_name: job.constructor.name,
          cron_job_schedule: job.schedule,
          cron_job_timezone: job.timezone,
        });

        // DISTRIBUTED MUTEX
        // Creates a mathematically unique lock key guaranteeing single-execution across all horizontal pods.
        const lockKey = `cron:lock:${job.constructor.name}`;
        // WHY: A 30-minute lock protects against "zombie locks". If the pod OOMs or is SIGKILL'd, the lock dissolves
        // automatically, allowing the next schedule tick to succeed.
        const lockTTL = 30 * 60;
        // WHY: Generates a cryptographically unique identifier for this specific execution attempt.
        const lockIdentity = randomUUID();

        try {
          const acquired = await this.lockingDatabase.getConnection().set(lockKey, lockIdentity, {
            NX: true,
            EX: lockTTL,
          });

          if (!acquired) {
            this.context.logger.info('Execution skipped: Distributed Mutex held by parallel replica instance.');
            return;
          }
        } catch (redisError) {
          // FAIL-SAFE: If Redis is offline, we fundamentally cannot guarantee exactly-once execution.
          // It is mathematically safer to skip a run (data is delayed) than to run it concurrently (data is corrupted/duplicated).
          this.context.logger.error(redisError, 'Failed to acquire distributed lock. Intentionally skipping job for safety.');
          return;
        }

        try {
          // SECONDARY SHUTDOWN GUARD: Check again in case SIGTERM arrived precisely during the Redis network round-trip.
          if (this.isShuttingDown) {
            this.context.logger.warn(`Shutdown signal received during lock acquisition. Aborting execution.`);
            return;
          }

          this.context.logger.info('Distributed Mutex acquired. Initiating job context...');
          const checkInId = createCronJobCheckIn(job.constructor.name);

          await this.executeJob(job, checkInId, lockKey);
        } finally {
          /**
           * ATOMIC MUTEX RELEASE
           * Regardless of domain failure, successful execution, or transient throws, the mutex MUST be actively released
           * at the end of the tick. This drastically frees up Redis RAM and allows immediate subsequent ticks.
           *
           * WHAT IT PROTECTS FROM (The Zombie Lock Race Condition):
           * If `executeJob` takes longer than 30 minutes, the TTL automatically expires and a DIFFERENT pod acquires the lock.
           * If we blindly ran `.del()`, we would delete the OTHER pod's lock. By using an atomic Lua script, we assert
           * that we only delete the lock if the value still matches our unique `lockIdentity`.
           */
          try {
            const releaseScript = `
              if redis.call("get", KEYS[1]) == ARGV[1] then
                return redis.call("del", KEYS[1])
              else
                return 0
              end
            `;

            const result = await this.lockingDatabase.getConnection().eval(releaseScript, {
              keys: [lockKey],
              arguments: [lockIdentity],
            });

            if (result === 1) {
              this.context.logger.debug('Distributed Mutex released explicitly');
            } else {
              this.context.logger.warn('Distributed Mutex expiration detected. Lock was already released or acquired by another replica.');
            }
          } catch (releaseError) {
            this.context.logger.warn(releaseError, 'Failed to explicitly execute atomic Mutex release (TTL will handle it)');
          }
        }
      } finally {
        this.activeExecutions--; // Strictly release the local pod execution lock at the absolute end of the tick.
      }
    };

    const scheduledJob = this.cron.schedule(job.schedule, jobHandler, options);
    this.jobs.push(scheduledJob);

    this.context.logger.info(`Job actively registered with schedule constraint: ${job.schedule}`);
  }

  /**
   * startAll
   * WHY: Exposes a manual trigger hook over all registered sequences, allowing delayed initialization.
   */
  public startAll(): void {
    this.jobs.forEach((job) => {
      try {
        job.start();
      } catch (error) {
        this.context.logger.error({ err: error }, 'Fatal error triggering internal job process during startAll phase');
      }
    });
    this.context.logger.info({ activeJobs: this.jobs.length }, 'All cron jobs formally started within the Node process.');
  }

  /**
   * stopAll
   *
   * HOW: Flips the shutdown sentinel, commands node-cron to halt, safely drains active executions, and severs TCP egress lines.
   */
  public async stopAll(): Promise<void> {
    this.isShuttingDown = true;

    this.jobs.forEach((job) => {
      job.stop();
    });

    if (this.activeExecutions > 0) {
      this.context.logger.info(`Waiting for ${this.activeExecutions} active cron execution(s) to finish cleanly...`);
      // ACTIVE DRAIN: Loop and hold the teardown sequence until the domain logic finishes,
      // preventing "Connection Terminated" crashes during mid-flight SQL queries.
      while (this.activeExecutions > 0) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      this.context.logger.info('All active mid-flight job executions successfully drained.');
    }

    if (this.publisher) {
      await this.publisher.disconnectPublisher();
      this.context.logger.info('Kafka egress connections forcefully terminated.');
    }

    this.context.logger.info('All active cron jobs halted.');
  }
}
/**
 * createMemoryDatabaseForCron
 *
 * Factory utility to initialize any auxiliary Redis states requested dynamically by the cron implementation.
 */
async function createMemoryDatabaseForCron(context: Context, cronJob: ICronJob): Promise<IMemoryDatabase | undefined> {
  if (!cronJob.requireMemoryDatabase) {
    return undefined;
  }

  const dbName = cronJob.memoryDatabaseName;
  if (!dbName) {
    throw new Error(`CronJob ${cronJob.constructor.name} requires a memory database but 'memoryDatabaseName' contract is undefined.`);
  }

  const memoryDatabase = createMemoryDatabase(context, config.data.redis[dbName as keyof typeof config.data.redis]);
  await memoryDatabase.connect();

  return memoryDatabase;
}

/**
 * createCronJobRunner
 *
 * Bootstraps the runner by dynamically loading the target job and precisely mapping dependencies.
 *
 * HOW IT WORKS:
 * 1. Reflectively analyzes 'SERVICE_NAME' to locate the job path.
 * 2. Injects the shared SQL database and primary Checkpoint cache.
 * 3. Mounts rigid OS signal listeners to guarantee safe Mutex release prior to container eviction.
 */
export const createCronJobRunner = async (context: Context): Promise<CronJobRunner> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Analyzing environment constraints and loading scheduled cron job...');

  const CronJob = await import(path.join(process.cwd(), servicePath));
  const cronJob: ICronJob = new CronJob.default();

  context.logger.info(`CronJob reflection complete: ${cronJob.constructor.name} loaded`);

  const deps = createDependencies(context);
  context = await deps.load();
  context.logger.info('Primary system dependencies mapped');

  if (cronJob.requireDatabase) {
    await context.database?.connect();
  }

  // A dedicated Redis connection is absolutely mandatory to maintain the integrity of the Mutex locks.
  const lockingDatabase = createMemoryDatabase(context, config.data.redis.cronjobs);
  await lockingDatabase.connect();

  const memoryDatabase = await createMemoryDatabaseForCron(context, cronJob);
  if (memoryDatabase) {
    context = { ...context, memoryDatabase };
  }

  // Instrument native cron with Sentry heartbeat metrics
  const cronWithCheckIn = wrapCronJob(cron);

  const cronJobRunner = new CronJobRunner(context, lockingDatabase, cronWithCheckIn);

  await cronJobRunner.schedule(cronJob);

  /**
   * GRACEFUL SHUTDOWN Orchestration
   *
   * WHAT IT PROTECTS FROM:
   * Hard crashes. Binds a 15s timer guarantee. Flushes active Kafka Producer memory, disconnects
   * Prisma pools, and explicitly transmits pending Sentry metrics before the Pod vanishes.
   */
  let isProcessShuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (isProcessShuttingDown) return;
    isProcessShuttingDown = true;

    context.logger.info(`Intercepted system signal: ${signal}. Commencing CronJob safe teardown...`);

    const forceExit = setTimeout(() => {
      context.logger.error('Teardown limits exceeded. Triggering strict process termination.');
      process.exit(1);
    }, 15000);

    try {
      await cronJobRunner.stopAll();

      await lockingDatabase.disconnect();
      if (memoryDatabase) await memoryDatabase.disconnect();
      if (cronJob.requireDatabase) await context.database?.disconnect();

      await deps.close();
      await flushErrors(); // Ensure Sentry records the shutdown event cleanly

      clearTimeout(forceExit);
      context.logger.info('CronJob Runner successfully unbound and cleanly terminated.');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Fatal structural crash detected during runner teardown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return cronJobRunner;
};
