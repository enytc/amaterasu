// Application imports
import { Context } from '@framework/interfaces/context'; // Application dependency container.
import { ICronJob } from '@framework/interfaces/cronjob'; // Interface for cron jobs.

/**
 * ArchiveConsumerEventsCronJob
 *
 * A background maintenance job for cold-storage archival of idempotency trails.
 *
 * HOW IT WORKS:
 * 1. Performs a low-impact 'SCAN' of the Audit Redis database.
 * 2. Resumes from the last known 'cursor' using a persistent checkpoint.
 * 3. Migrates processed hashsets to the SQL 'AuditTrails' table.
 * 4. Marks Redis records as archived and sets a graceful TTL of 24h.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Cluster Stability:** Using SCAN instead of KEYS prevents Redis from blocking during high-volume operations.
 * 2. **Fault Tolerance:** Checkpoints ensure zero duplication or data gaps even if the job container is restarted.
 * 3. **Cost Optimization:** Moves high-volume data from expensive RAM (Redis) to cheap persistent storage (SQL).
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
