// Application imports
import config from '@config/configuration'; // Global configuration for Kafka topics and schema names.
import { maskData } from '@framework/helpers/mask-data';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Consumer interfaces.
import { Context } from '@framework/interfaces/context'; // Application context.
import { TransientConsumerError } from '@framework/kafka/consumer'; // Error class for triggering exponential backoff.
import { PrismaClient } from '@prisma/client'; // Prisma client for database interactions.

/**
 * DeadLettersProcessorConsumer
 *
 * A specialized consumer responsible for orchestrating the "Self-Healing" message retry cycle.
 *
 * HOW IT WORKS:
 * 1. Intercepts failures routed to the Dead Letter Queue (DLQ).
 * 2. Implements an agnostic retry loop with exponential backoff (2^retry * 1s).
 * 3. Re-pumps the message into the original topic after the wait period.
 * 4. Persists terminal failures (5 retries) to SQL for human audit/replay.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Reliability:** Ensures that transient failures (DB locks, network blips) don't result in data loss.
 * 2. **Cluster Health:** Exponential backoff prevents "Retry Storms" that could overwhelm a recovering dependency.
 * 3. **Observability:** Provides a searchable SQL audit trail for unrecoverable errors.
 */
export default class DeadLettersProcessorConsumer implements IConsumer {
  /**
   * The Kafka topic to subscribe to (The Dead Letter Queue).
   */
  public readonly topic: string = config.data.kafka.deadLetterTopic;

  /**
   * The Avro schema name used to decode messages from this topic.
   */
  public readonly schema: string = config.data.kafka.deadLetterSchemaName;

  /**
   * Schemas are dynamically resolved; no static pre-registration needed for the target topics.
   */
  public readonly useSchemas: Array<string> = [];

  /**
   * Maximum number of retry attempts before giving up and persisting to SQL.
   */
  private readonly MAX_RETRIES = 5;

  /**
   * Processes an incoming dead letter message.
   *
   * @param context The application context.
   * @param payload The decoded message payload and metadata.
   * @returns A promise resolving to a ConsumerResponse (optionally a re-publish instruction).
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const { topic: originalTopic, schemaName, payload: rawPayload, metadata: rawMetadata, error, error_stack: errorStack, partition, offset } = payload.payload;

    const safeTopic = originalTopic || 'unknown-topic';
    const safeSchemaName = schemaName || 'unknown-schema';

    /**
     * SAFE METADATA & PAYLOAD PARSING
     * WHY: If the payload was a Poison Pill (unparseable Avro), the framework sends it here as raw Base64.
     * Calling JSON.parse directly would crash this consumer, endlessly nesting the DLQ messages.
     * By wrapping it in a try/catch, we safely preserve the corrupted data.
     */
    let metadata: Record<string, any> = {};
    try {
      metadata = rawMetadata ? JSON.parse(rawMetadata) : {};
    } catch {
      context.logger.warn({ rawMetadata }, 'Failed to parse raw metadata as JSON. Proceeding with raw metadata.');
      metadata = { _raw: rawMetadata };
    }

    let parsedPayload: any = {};
    try {
      parsedPayload = rawPayload ? JSON.parse(rawPayload) : {};
    } catch {
      context.logger.warn('Failed to parse raw payload as JSON. It might be base64 encoded from a raw routing fallback.');
      parsedPayload = { _raw: rawPayload };
    }

    /**
     * DATABASE INTEGRITY GUARD:
     * If the SQL database isn't injected, we fundamentally cannot process dead letters.
     * We throw a hard standard Error so the overarching framework crashes the loop and restarts the pod.
     */
    if (!context.database) {
      throw new Error('Mission Critical Dependency Missing: SQL Database is not initialized in context.');
    }

    /**
     * LOOP PROTECTION:
     * If the original topic is the dead-letter topic itself, we have a circular failure.
     * We MUST persist and stop immediately.
     */
    if (safeTopic === config.data.kafka.deadLetterTopic || safeTopic.endsWith(`-${config.data.kafka.deadLetterTopic}`)) {
      context.logger.error({ originalTopic: safeTopic, error }, 'Circular DLQ detected. Persisting and stopping.');

      const prisma: PrismaClient = context.database!.getClient();

      try {
        await prisma.deadLetters.create({
          data: {
            topic: safeTopic,
            schemaName: safeSchemaName,
            partition: String(partition || '0'),
            offset: String(offset || '0'),
            payload: parsedPayload,
            metadata: metadata,
            error: error || 'Unknown Error',
            errorStack: errorStack || '',
          },
        });
      } catch (dbError) {
        // WHY: If PostgreSQL is down, we must throw TransientConsumerError so KafkaJS backs off.
        // If we threw a normal Error, the framework would nest it in another DLQ message.
        throw new TransientConsumerError(`Failed to persist circular DLQ message to database: ${dbError instanceof Error ? dbError.message : String(dbError)}`);
      }

      return {};
    }

    const retryCount = parseInt(metadata.retries || '0', 10);
    const isDecodingFailure = error?.startsWith('Decoding Failure:');

    context.logger.info({ originalTopic: safeTopic, schemaName: safeSchemaName, retryCount }, 'Processing message from Dead Letter Queue...');
    context.logger.debug({ error, payload: maskData(parsedPayload) }, 'DLQ Error and Payload Details');

    // --- CASE A: Terminal Failure (Limit Reached or Unrecoverable) ---
    // WHY: A Decoding Failure means the binary is garbage. Replaying it will never magically fix the binary. It's instantly terminal.
    if (retryCount >= this.MAX_RETRIES || isDecodingFailure) {
      const reason = isDecodingFailure ? 'Decoding Failure (Unrecoverable)' : 'Max Retries Reached';
      context.logger.warn({ originalTopic: safeTopic, retryCount, reason }, 'Terminal failure reached. Persisting to SQL dead letters store.');

      const prisma: PrismaClient = context.database!.getClient();

      try {
        await prisma.deadLetters.create({
          data: {
            topic: safeTopic,
            schemaName: safeSchemaName,
            partition: String(partition || '0'),
            offset: String(offset || '0'),
            payload: parsedPayload,
            metadata,
            error: error || reason,
            errorStack: errorStack || '',
          },
        });
      } catch (dbError) {
        throw new TransientConsumerError(`Failed to persist terminal failure to database: ${dbError instanceof Error ? dbError.message : String(dbError)}`);
      }

      return {}; // Stop processing.
    }

    // --- CASE B: Dynamic Retry with Exponential Backoff ---
    /**
     * Backoff Strategy:
     * Retry 1: 2s (2^1)
     * Retry 2: 4s (2^2)
     * Retry 3: 8s (2^3)
     * Retry 4: 16s (2^4)
     * Retry 5: 32s (2^5)
     */
    const backoffMs = Math.pow(2, retryCount) * 1000;
    context.logger.info({ retryCount, backoffMs }, `Applying exponential backoff before retry...`);

    // Non-blocking wait using a promise-based timeout.
    // WHY: This blocks the partition consumption for the duration of the backoff.
    // In extreme scale, a separate DLQ-replayer cronjob is better, but this handles standard transient faults flawlessly.
    await new Promise((resolve) => setTimeout(resolve, backoffMs));

    context.logger.info({ originalTopic: safeTopic, schemaName: safeSchemaName }, 'Re-publishing message for dynamic retry.');

    /**
     * LOCAL SCHEMA REGISTRATION:
     * Since we reverted global dynamic registration in the framework, we must
     * manually ensure the target schema is registered here before re-publishing.
     * This keeps the rest of the framework strict while allowing this specific
     * service to be agnostic.
     */
    if (context.dataStreaming && safeSchemaName !== 'unknown-schema') {
      context.logger.info({ schemaName: safeSchemaName }, 'Registering target schema locally in DLQ processor...');
      try {
        await context.dataStreaming.registerSchemas([safeSchemaName]);
      } catch (registryError) {
        throw new TransientConsumerError(
          `Failed to lazily register schema ${safeSchemaName} during DLQ replay: ${registryError instanceof Error ? registryError.message : String(registryError)}`,
        );
      }
    } else if (safeSchemaName === 'unknown-schema') {
      // WHY: If we don't know the schema, we cannot publish it back to the typed topic. We must mark it terminal.
      throw new Error('Cannot dynamically retry message with unknown schema. It will be routed back to DLQ as terminal.');
    }

    /**
     * Agnostic Re-Publishing:
     * We return a standard ConsumerResponse. The KafkaConsumer framework
     * will now find the schema in its local cache and perform the publish.
     */
    return {
      topic: safeTopic,
      schemaName: safeSchemaName,
      payload: parsedPayload,
      metadata: {
        ...metadata,
      },
    };
  }
}
