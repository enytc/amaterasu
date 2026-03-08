// Application imports
import config from '@config/configuration'; // Global configuration for Kafka topics and schema names.
import { maskData } from '@framework/helpers/mask-data';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Consumer interfaces.
import { Context } from '@framework/interfaces/context'; // Application context.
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

    /**
     * LOOP PROTECTION:
     * If the original topic is the dead-letter topic itself, we have a circular failure.
     * We MUST persist and stop immediately.
     */
    if (originalTopic === config.data.kafka.deadLetterTopic || originalTopic.endsWith(`-${config.data.kafka.deadLetterTopic}`)) {
      context.logger.error({ originalTopic, error }, 'Circular DLQ detected. Persisting and stopping.');

      const prisma: PrismaClient = context.database!.getClient();

      await prisma.deadLetters.create({
        data: {
          topic: originalTopic,
          schemaName,
          partition: String(partition),
          offset: String(offset),
          payload: rawPayload ? JSON.parse(rawPayload) : {},
          metadata: rawMetadata ? JSON.parse(rawMetadata) : {},
          error: error || 'Unknown Error',
          errorStack: errorStack || '',
        },
      });

      return {};
    }

    // Robust parsing of metadata and payload.
    const metadata = rawMetadata ? JSON.parse(rawMetadata) : {};
    const parsedPayload = rawPayload ? JSON.parse(rawPayload) : {};
    const retryCount = parseInt(metadata.retries || '0', 10);

    context.logger.info({ originalTopic, schemaName, retryCount }, 'Processing message from Dead Letter Queue...');
    context.logger.debug({ error, payload: maskData(parsedPayload) }, 'DLQ Error and Payload Details');

    // --- CASE A: Terminal Failure (Limit Reached) ---
    if (retryCount >= this.MAX_RETRIES) {
      context.logger.warn({ originalTopic, retryCount }, 'Max retries reached. Persisting to SQL dead letters store.');

      const prisma: PrismaClient = context.database!.getClient();

      await prisma.deadLetters.create({
        data: {
          topic: originalTopic,
          schemaName,
          partition: String(partition),
          offset: String(offset),
          payload: parsedPayload,
          metadata,
          error: error || 'Max Retries Reached',
          errorStack: errorStack || '',
        },
      });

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
    await new Promise((resolve) => setTimeout(resolve, backoffMs));

    context.logger.info({ originalTopic, schemaName }, 'Re-publishing message for dynamic retry.');

    /**
     * LOCAL SCHEMA REGISTRATION:
     * Since we reverted global dynamic registration in the framework, we must
     * manually ensure the target schema is registered here before re-publishing.
     * This keeps the rest of the framework strict while allowing this specific
     * service to be agnostic.
     */
    if (context.dataStreaming) {
      context.logger.info({ schemaName }, 'Registering target schema locally in DLQ processor...');
      await context.dataStreaming.registerSchemas([schemaName]);
    }

    /**
     * Agnostic Re-Publishing:
     * We return a standard ConsumerResponse. The KafkaConsumer framework
     * will now find the schema in its local cache and perform the publish.
     */
    return {
      topic: originalTopic,
      schemaName,
      payload: parsedPayload,
      metadata: {
        ...metadata,
      },
    };
  }
}
