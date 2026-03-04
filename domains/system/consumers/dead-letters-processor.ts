// Application imports
import config from '@config/configuration'; // Global configuration for Kafka topics and schema names.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Consumer interfaces.
import { Context } from '@framework/interfaces/context'; // Application context.
import { PrismaClient } from '@prisma/client'; // Prisma client for database interactions.
import { maskData } from '@framework/helpers/mask-data';

/**
 * DeadLettersProcessorConsumer Class
 *
 * This consumer implements an agnostic, dynamic retry mechanism with exponential backoff.
 *
 * WORKFLOW:
 * 1. Receives a message from the Dead Letter Topic.
 * 2. Checks the 'retries' count in metadata.
 * 3. If retries < limit (5):
 *    - Calculates backoff delay: 2^retries * 1000ms.
 *    - Waits for the delay (non-blocking).
 *    - Re-publishes the message to its original topic using its original schema.
 * 4. If retries >= limit:
 *    - Persists the final failure details into the DeadLetters database table for manual intervention.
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

    const metadata = JSON.parse(rawMetadata);
    const retryCount = parseInt(metadata.retries || '0', 10);

    context.logger.info({ originalTopic, schemaName, retryCount }, 'Processing message from Dead Letter Queue...');
    context.logger.debug({ error, payload: maskData(JSON.parse(rawPayload)) }, 'DLQ Error and Payload Details');

    // --- CASE A: Terminal Failure (Limit Reached) ---
    if (retryCount >= this.MAX_RETRIES) {
      context.logger.warn({ originalTopic, retryCount }, 'Max retries reached. Persisting to SQL dead letters store.');

      const prisma: PrismaClient = context.database!.getClient();

      await prisma.deadLetters.create({
        data: {
          topic: originalTopic,
          schemaName,
          partition,
          offset,
          payload: JSON.parse(rawPayload),
          metadata,
          error,
          errorStack,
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
     * Agnostic Re-Publishing:
     * We return a standard ConsumerResponse. The KafkaConsumer framework
     * will automatically register the schema if it's not already in cache
     * and publish the payload to the original topic.
     */
    return {
      topic: originalTopic,
      schemaName,
      payload: JSON.parse(rawPayload),
      metadata: {
        ...metadata,
        // The retry count is automatically incremented by the KafkaConsumer framework
        // logic when it prepares the DLQ message, but since we are re-publishing
        // manually here as a 'next step', we preserve the current state and let the
        // downstream consumer fail again if needed.
      },
    };
  }
}
