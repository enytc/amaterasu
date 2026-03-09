// Application imports
// Domain logic for vault state management
import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault'; // WHY: Transition vault status to ACTIVE upon completion.
import { publishCreationEventSchema } from '@domains/portfolio/wallets/schemas'; // Import schema for final stage event decoding.
import { publishCreationEventTopic } from '@domains/portfolio/wallets/topics'; // Import topic defining the termination point of the Kafka chain.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core interfaces for Kafka consumer implementation.
import { Context } from '@framework/interfaces/context'; // Import application context for logger, pubsub, and system access.
import { ImplementationMode } from '@framework/interfaces/implementation'; // WHY: Specify the execution mode for the domain implementation.

/**
 * WalletPublishCreationEventConsumer Class
 *
 * This consumer is the eighth and final stage in the wallet/vault creation asynchronous workflow.
 *
 * HOW IT WORKS:
 * 1. It receives a signal that the vault wallet record has been successfully updated with blockchain data.
 * 2. It transitions the vault record to 'ACTIVE' state via the VaultDomain.
 * 3. It waits for 5 seconds (safety delay) to ensure global database replication/persistence consistency.
 * 4. It publishes a `VAULT_CREATION_COMPLETED` event via the framework's PubSub system to notify frontends/subscribers.
 * 5. It returns an empty object, effectively terminating the Kafka event chain.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Final State Transition:** Ensuring the vault is ACTIVE at the very end of the blockchain orchestration prevents users from interacting with unprovisioned assets.
 * 2. **Safety Delay:** In distributed systems with multi-region or read-replica setups, a small delay prevents frontends from querying stale data immediately after receiving a success signal.
 * 3. **Real-time UX:** Using PubSub allows the frontend to react instantly to the background process completion without polling.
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
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId }, 'Initiating final vault creation workflow completion sequence...');

    // Log the execution of the final stage, masking any sensitive metadata.
    context.logger.debug({ payload: maskData(payload) }, 'Raw final publish creation event request received');

    // 1. Vault Activation.
    // HOW: Instantiates the vault domain in 'Consumer' mode to handle background state transitions.
    const vaultImplementation = new VaultImplementation(ImplementationMode.Consumer, context);
    // WHY: Marks the vault as ACTIVE now that all blockchain-side provisioning (wallets/addresses) is verified.
    await vaultImplementation.activateVault(userId);

    context.logger.debug({ userId }, 'Vault activated in database. Waiting for database replication consensus before publishing PubSub event...');

    // 2. Propagation Delay.
    // Wait for 5 seconds to ensure all database transactions are fully committed
    // and replicated across all instances before the frontend receives the update signal.
    // WHY: This prevents "race conditions" where the frontend might try to fetch the new wallet address before the DB replica has it.
    await new Promise((resolve) => setTimeout(resolve, 5000));

    // 3. User Notification.
    // Notify the system and frontend via the internal PubSub mechanism.
    await context.pubSub?.publish('VAULT_CREATION_COMPLETED', {
      vaultCreationCompleted: {
        userId,
        success: true, // Signal that the entire account + vault creation flow succeeded.
      },
    });

    // Log the successful completion of the entire flow.
    context.logger.info({ userId }, 'Vault flow completed. Real-time PubSub event VAULT_CREATION_COMPLETED dispatched successfully.');

    // Return empty object to terminate the Kafka chain.
    // This stops the recursive processing by the Kafka framework.
    return {};
  }
}
