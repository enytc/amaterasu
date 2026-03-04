// Application imports
import { Context } from '@framework/interfaces/context'; // Application dependency container.
import { ICronJob } from '@framework/interfaces/cronjob'; // Interface for cron jobs.

/**
 * ArchiveConsumerEventsCronJob Class
 *
 * This job is responsible for migrating event idempotency data from the hot
 * memory database (Redis/Audit) to the cold persistent store (SQL/AuditTrails).
 *
 * SCALABILITY STRATEGY:
 * 1. Uses 'SCAN' instead of 'KEYS *' to avoid blocking Redis in hyper-scale environments.
 * 2. Uses 'CronJobCheckpoint' to store the SCAN cursor, allowing the job to resume
 *    exactly where it left off after a crash or at the next schedule tick.
 * 3. Implements 1-by-1 processing with atomic updates to ensure data consistency
 *    between Redis and SQL.
 */
export default class ArchiveConsumerEventsCronJob implements ICronJob {
  /**
   * Run every day at 11 PM.
   */
  public readonly schedule: string = '0 23 * * *';

  public readonly timezone: string = 'America/Sao_Paulo';

  /**
   * Prevent local overlap. Distributed locking is handled by the runner.
   */
  public readonly noOverlap: boolean = true;

  /**
   * Requires SQL database for AuditTrails persistence.
   */
  public readonly requireDatabase: boolean = true;

  /**
   * Requires MemoryDatabase (Audit) to read idempotency records.
   */
  public readonly requireMemoryDatabase: boolean = true;

  /**
   * Explicitly connect to the 'audit' Redis database.
   */
  public readonly memoryDatabaseName = 'audit' as const;

  /**
   * No Kafka streaming required for this archival job.
   */
  public readonly requireDataStreaming: boolean = false;

  public readonly useSchemas: Array<string> = [];

  /**
   * Job execution logic.
   *
   * @param context The application context enriched with DB and Checkpoint helper.
   */
  public async handler(context: Context) {
    const jobName = this.constructor.name;
    context.logger.info({ jobName }, 'Starting consumer events archival...');

    const prisma = context.database!.getClient();
    const redis = context.memoryDatabase!.getConnection();
    const checkpoint = context.cronJobCheckpoint!;

    /**
     * Recovery/Resume Logic:
     * We retrieve the last saved cursor from the checkpoint store.
     * If no cursor exists, we start from '0'.
     */
    const savedCursor = await checkpoint.get(jobName, 'cursor');
    let cursor = savedCursor || '0';

    context.logger.debug({ cursor }, 'Resuming archival from cursor');

    // Stats for logging
    let processedCount = 0;
    let skippedCount = 0;

    try {
      /**
       * SCAN Implementation:
       * We iterate through the keyspace using the cursor.
       * 'COUNT 100' is a hint to Redis to return roughly 100 keys per iteration,
       * preventing network spikes while maintaining throughput.
       */
      const result = await redis.scan(cursor, {
        COUNT: 100,
      });

      cursor = result.cursor;
      const keys = result.keys;

      for (const key of keys) {
        // Skip system/internal keys or checkpoints to avoid recursive archival.
        if (key.startsWith('cron:')) {
          continue;
        }

        // Fetch all fields for the current hashset.
        const data = await context.memoryDatabase!.getHashSet(key);

        if (!data) {
          continue;
        }

        // Rule: Ignore hashsets that are already archived.
        if (data.archived === 'true') {
          skippedCount++;
          continue;
        }

        /**
         * Mapping Logic:
         * We translate the Redis hash fields (EventData) to the Prisma AuditTrails model.
         * Note: input, output, and metadata are stored as JSON strings in Redis.
         */
        const metadata = JSON.parse(data.metadata);

        await prisma.auditTrails.create({
          data: {
            topic: data.topic,
            previousTopic: metadata.previous_topic || null,
            previousSchemaName: metadata.previous_schema_name || null,
            nextTopic: data.next_topic || null,
            nextSchemaName: data.next_schema_name || null,
            input: JSON.parse(data.input),
            output: data.output ? JSON.parse(data.output) : null,
            metadata,
            status: data.status || null,
            error: data.error || null,
            archived: 'true',
            processedAt: data.processed_at ? new Date(data.processed_at) : null,
            failedAt: data.failed_at ? new Date(data.failed_at) : null,
            archivedAt: new Date(),
          },
        });

        /**
         * Finalization Logic:
         * 1. Mark as archived in Redis to prevent duplicate processing in next scan.
         * 2. Set TTL to 1 day (86400s). This removes the record from 'hot' storage
         *    automatically after enough time has passed for any late retries.
         */
        await context.memoryDatabase!.updateHashSet(key, { archived: 'true' }, 86400);

        processedCount++;
      }

      /**
       * Commit logic:
       * Save the next cursor to the checkpoint.
       * If cursor is '0', the scan cycle is complete. We clear the checkpoint.
       */
      if (cursor === '0') {
        context.logger.info('Full scan cycle complete. Resetting cursor.');
        await checkpoint.clear(jobName);
      } else {
        await checkpoint.set(jobName, cursor, 'cursor');
      }

      context.logger.info({ processedCount, skippedCount, nextCursor: cursor }, 'Archival batch finished successfully');
    } catch (error) {
      context.logger.error(error, 'Critical error during consumer events archival');
      // We don't re-throw here because we want the runner to gracefully handle the failure
      // and let the next schedule tick try again from the last saved cursor.
    }
  }
}
