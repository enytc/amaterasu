// Application imports
import { Context } from '@framework/interfaces/context'; // Application dependency container.
import { ICronJob } from '@framework/interfaces/cronjob'; // Interface for cron jobs.
import { Prisma } from '@prisma/client'; // Prisma types for error matching.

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
   * Safely parses JSON payloads to prevent a single malformed Redis record from permanently blocking the archival job.
   */
  private safeParseJSON(data: string | undefined | null, fallback: any = {}): any {
    if (!data) return fallback;
    try {
      return JSON.parse(data);
    } catch {
      return { _raw: data, _parse_error: true };
    }
  }

  /**
   * processKey
   *
   * Isolates the mapping, archival, and TTL logic for a single Redis key.
   *
   * WHY: Breaking this out of the main loop dramatically reduces cognitive complexity
   * and scopes variables strictly to the key being processed.
   */
  private async processKey(context: Context, prisma: Prisma.TransactionClient | any, key: string): Promise<'processed' | 'skipped'> {
    // Fetch all fields for the current hashset.
    const data = await context.memoryDatabase!.getHashSet(key);

    if (!data) {
      return 'skipped';
    }

    // Rule: Ignore hashsets that are already archived.
    if (data.archived === 'true') {
      return 'skipped';
    }

    /**
     * STATE INTEGRITY GUARD:
     * We must never archive an event that is actively being processed by a consumer.
     * Doing so would cause the final status ('processed'/'failed') to be lost in Postgres.
     */
    if (data.status === 'processing') {
      const updatedAt = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
      const ageInHours = (Date.now() - updatedAt) / (1000 * 60 * 60);

      // If it's been processing for less than 24 hours, the deadlock breaker might still be working on it.
      if (ageInHours < 24) {
        return 'skipped';
      }

      // If it's older than 24h and still 'processing', the topic is dead or the lock is permanently orphaned.
      // We forcefully archive it so it doesn't pollute Redis forever.
      data.status = 'orphaned';
    }

    /**
     * Mapping Logic:
     * We translate the Redis hash fields (EventData) to the Prisma AuditTrails model.
     * Note: input, output, and metadata are safely parsed to prevent JSON.parse crashes.
     */
    const metadata = this.safeParseJSON(data.metadata);
    const input = this.safeParseJSON(data.input);
    const output = data.output ? this.safeParseJSON(data.output, null) : null;

    try {
      /**
       * Exactly-Once Archival:
       * We use the Redis `key` as the SQL `idempotencyKey` unique identifier.
       * If the container crashes *after* the SQL insert but *before* the Redis TTL update,
       * the next job run will attempt to insert the same key and trigger a P2002 Unique Constraint error.
       */
      await prisma.auditTrails.create({
        data: {
          idempotencyKey: key, // CRITICAL: Explicitly maps the Redis Idempotency Key to a Unique SQL index.
          topic: data.topic || 'unknown',
          previousTopic: metadata.previous_topic || null,
          previousSchemaName: metadata.previous_schema_name || null,
          nextTopic: data.next_topic || null,
          nextSchemaName: data.next_schema_name || null,
          input: input,
          output: output,
          metadata: metadata,
          status: data.status || null,
          error: data.error || null,
          archived: 'true',
          processedAt: data.processed_at ? new Date(data.processed_at) : null,
          failedAt: data.failed_at ? new Date(data.failed_at) : null,
          archivedAt: new Date(),
        },
      });
    } catch (dbError) {
      if (dbError instanceof Prisma.PrismaClientKnownRequestError && dbError.code === 'P2002') {
        // We ignore the P2002 error because it means the data is already safely archived in Postgres.
      } else {
        // Re-throw generic DB errors (e.g. connection drops) so we don't accidentally mark Redis as archived.
        throw dbError;
      }
    }

    /**
     * Finalization Logic:
     * 1. Mark as archived in Redis to prevent duplicate processing in next scan.
     * 2. Set TTL to 1 day (86400s). This removes the record from 'hot' storage
     *    automatically after enough time has passed for any late retries.
     */
    await context.memoryDatabase!.updateHashSet(key, { archived: 'true' }, 86400);

    return 'processed';
  }

  /**
   * Job execution logic.
   *
   * @param context The application context enriched with DB and Checkpoint helper.
   */
  public async handler(context: Context) {
    const jobName = this.constructor.name;
    context.logger.info({ jobName }, 'Starting consumer events archival...');

    if (!context.database) {
      throw new Error('Mission Critical Dependency Missing: SQL Database is not initialized in context.');
    }

    if (!context.memoryDatabase) {
      throw new Error('Mission Critical Dependency Missing: Memory Database is not initialized in context.');
    }

    const prisma = context.database.getClient();
    const redis = context.memoryDatabase.getConnection();
    const checkpoint = context.cronJobCheckpoint!;

    /**
     * Recovery/Resume Logic:
     * We retrieve the last saved cursor from the checkpoint store.
     */
    const savedCursor = await checkpoint.get(jobName, 'cursor');
    let cursor = savedCursor || '0';

    context.logger.debug({ cursor }, 'Resuming archival from cursor');

    // Stats for logging
    let processedCount = 0;
    let skippedCount = 0;

    try {
      /**
       * HYPER-SCALE SCAN LOOP:
       * The job runs daily, so it MUST process the entire keyspace (or until the cursor resets to 0).
       * We use a do-while loop to continuously page through Redis without exhausting RAM.
       */
      let isScanActive = true;

      do {
        const result = await redis.scan(cursor, {
          COUNT: 1000, // Process 1000 keys per iteration for high throughput.
        });

        // Node Redis v4 expects strings for cursors.
        cursor = String(result.cursor);
        const keys = result.keys;

        /**
         * PARALLEL BATCH PROCESSING:
         * We chunk the 1000 keys into micro-batches of 50 to maximize Postgres insert speed
         * without saturating the connection pool.
         */
        const batchSize = 50;
        for (let i = 0; i < keys.length; i += batchSize) {
          const batch = keys.slice(i, i + batchSize);

          await Promise.all(
            batch.map(async (key) => {
              if (key.startsWith('cron:')) return; // Ignore internal system keys.

              const res = await this.processKey(context, prisma, key);
              if (res === 'processed') {
                processedCount++;
              } else {
                skippedCount++;
              }
            }),
          );
        }

        /**
         * Checkpoint logic:
         * Save the next cursor to the checkpoint safely.
         */
        if (cursor === '0') {
          isScanActive = false;
          context.logger.info('Full Redis scan cycle complete. Resetting cursor.');
          await checkpoint.clear(jobName);
        } else {
          await checkpoint.set(jobName, cursor, 'cursor');
        }

        // WHY: Defends against Node.js Event Loop starvation.
        // Pausing briefly allows the main thread to process incoming HTTP/Kafka traffic.
        await new Promise((resolve) => setImmediate(resolve));
      } while (isScanActive);

      context.logger.info({ processedCount, skippedCount }, 'Archival job finished successfully');
    } catch (error) {
      context.logger.error({ err: error }, 'Critical error during consumer events archival');
      // We don't re-throw here because we want the runner to gracefully handle the failure
      // and let the next schedule tick try again from the last saved cursor.
    }
  }
}
