// Application imports
import config from '@config/configuration';
import { captureException, createCronJobCheckIn, flushErrors, markCronJobAsFailed, markCronJobAsSuccess, wrapCronJob } from '@framework/dependencies/error-reporter';
import { formatToServicePath } from '@framework/helpers/format-service-name';
import { Context } from '@framework/interfaces/context';
import { ICronJob } from '@framework/interfaces/cronjob';
import { createPublisher } from '@framework/kafka/consumer';
import { createDependencies } from '@shared/dependencies';

// Module imports
import cron, { ScheduledTask, TaskOptions } from 'node-cron';
import path from 'path';

const cronWithCheckIn = wrapCronJob(cron);

class CronJobRunner {
  private readonly context: Context;
  private jobs: ScheduledTask[] = [];

  constructor(context: Context) {
    this.context = context;
  }

  public async schedule(job: ICronJob) {
    const cronValidation = cronWithCheckIn.validate(job.schedule);

    if (!cronValidation) {
      const errorMessage = `Invalid cron schedule: ${job.schedule}`;

      this.context.logger.error(errorMessage);

      throw new Error(errorMessage);
    }

    const options: TaskOptions = {
      name: config.framework.service.name,
      timezone: job.timezone,
      noOverlap: job.noOverlap,
    };

    const publisher = await createPublisher(this.context);

    if (job.requireDataStreaming) {
      this.context.logger.info('Registering schemas...');

      await publisher.registerSchemas(job.useSchemas);

      this.context.logger.info('Schemas registered');

      await publisher.connectPublisher();
    }

    const jobHandler = async () => {
      this.context.logger = this.context.logger.child({
        cron_job_name: job.constructor.name,
        cron_job_schedule: job.schedule,
        cron_job_timezone: job.timezone,
        cron_job_no_overlap: job.noOverlap,
      });

      this.context.logger.info('Running job...');

      const checkInId = createCronJobCheckIn(job.constructor.name);

      try {
        await job.handler({ ...this.context, dataStreaming: publisher });

        markCronJobAsSuccess(job.constructor.name, checkInId);
      } catch (error) {
        this.context.logger.error(error, 'An error occured inside the job');

        markCronJobAsFailed(job.constructor.name, checkInId);

        const errorID = captureException(error);

        this.context.logger.error({ error_id: errorID }, 'Error sent to error reporter');
      }

      this.context.logger.info('Job completed');
    };

    const scheduledJob = cronWithCheckIn.schedule(job.schedule, jobHandler, options);

    this.jobs.push(scheduledJob);

    this.context.logger.info(`Job scheduled with schedule: ${job.schedule}`);
  }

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

  public stopAll(): void {
    this.jobs.forEach((job) => {
      job.stop();
    });

    this.context.logger.info('All cron jobs stopped');
  }
}

export const createCronJobRunner = async (context: Context): Promise<CronJobRunner> => {
  const serviceName = config.framework.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading cron job...');

  const CronJob = await import(path.join(process.cwd(), servicePath));
  const cronJob = new CronJob.default();

  context.logger.info(`Cron job ${cronJob.constructor.name} loaded successfully`);

  const deps = createDependencies(context);

  context = await deps.load();

  const cronJobRunner = new CronJobRunner(context);

  // Schedule job
  await cronJobRunner.schedule(cronJob);

  const gracefulShutdown = async () => {
    context.logger.info('Shutting down CronJob runner gracefully...');

    try {
      cronJobRunner.stopAll();
      await deps.close();
      await flushErrors();

      context.logger.info('CronJob runner shutdown complete');
    } catch (error) {
      context.logger.error(error, 'Error while stopping jobs');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return cronJobRunner;
};
