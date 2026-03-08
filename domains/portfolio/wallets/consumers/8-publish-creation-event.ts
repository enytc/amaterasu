// Application imports
import { publishCreationEventSchema } from '@domains/portfolio/wallets/schemas'; // Import schema for final stage event decoding.
import { publishCreationEventTopic } from '@domains/portfolio/wallets/topics'; // Import topic defining the termination point of the Kafka chain.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core interfaces for Kafka consumer implementation.
import { Context } from '@framework/interfaces/context'; // Import application context for logger, pubsub, and system access.

/**
 * WalletPublishCreationEventConsumer Class
 *
 * This consumer is the eighth and final stage in the wallet/vault creation asynchronous workflow.
 *
 * HOW IT WORKS:
 * 1. It receives a signal that the vault wallet record has been successfully updated with blockchain data.
 * 2. It waits for 5 seconds (safety delay) to ensure global database replication/persistence consistency.
 * 3. It publishes a `VAULT_CREATION_COMPLETED` event via the framework's PubSub system to notify frontends/subscribers.
 * 4. It returns an empty object, effectively terminating the Kafka event chain.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Safety Delay:** In distributed systems with multi-region or read-replica setups, a small delay prevents frontends from querying stale data immediately after receiving a success signal.
 * 2. **Real-time UX:** Using PubSub allows the frontend to react instantly to the background process completion without polling.
 * 3. **Observability:** Finalizing with an explicit log and event ensures the entire lifecycle of the wallet creation is accounted for.
 */
export default class WalletPublishCreationEventConsumer implements IConsumer {
  // Kafka topic for the final publication event.
  public readonly topic: string = publishCreationEventTopic;
  // Schema used to decode the final creation stage message.
  public readonly schema: string = publishCreationEventSchema;
  // No further schemas are required as this is the termination point.
  public readonly useSchemas: Array<string> = [];

  /**
   * Main processing logic for the final workflow stage.
   *
   * @param context Application context.
   * @param payload Incoming Kafka payload.
   * @returns Empty object to signal termination.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    // Log the execution of the final stage, masking any sensitive metadata.
    context.logger.info({ payload: maskData(payload) }, 'Consumer WalletPublishCreationEventConsumer executed');

    // Retrieve the user_id from metadata headers to identify the recipient of the notification.
    const userId = payload.metadata['user_id'] as string;

    // Wait for 5 seconds to ensure all database transactions are fully committed
    // and replicated across all instances before the frontend receives the update signal.
    // WHY: This prevents "race conditions" where the frontend might try to fetch the new wallet address before the DB replica has it.
    await new Promise((resolve) => setTimeout(resolve, 5000));

    // Notify the system and frontend via the internal PubSub mechanism.
    await context.pubSub?.publish('VAULT_CREATION_COMPLETED', {
      vaultCreationCompleted: {
        userId,
        success: true, // Signal that the entire account + vault creation flow succeeded.
      },
    });

    // Log the successful completion of the entire flow.
    context.logger.info('Vault flow completed. Event VAULT_CREATION_COMPLETED sent successfully');

    // Return empty object to terminate the Kafka chain.
    // This stops the recursive processing by the Kafka framework.
    return {};
  }
}
