// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet'; // Import domain implementation to handle persistence of provider-returned data into the local database.
import { publishCreationEventSchema, updateVaultWalletSchema } from '@domains/portfolio/wallets/schemas'; // Import schemas for input decoding and output encoding.
import { publishCreationEventTopic, walletsUpdateVaultWalletTopic } from '@domains/portfolio/wallets/topics'; // Import topics to define the Kafka stage transitions.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core interfaces for Kafka consumer implementation.
import { Context } from '@framework/interfaces/context'; // Import application context for logger, database, and system resources.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Import mode to set implementation behavior.

/**
 * WalletUpdateVaultWalletConsumer Class
 *
 * This consumer is responsible for updating the local database record for the vault wallet with the details returned by the blockchain provider.
 *
 * HOW IT WORKS:
 * 1. It receives the vault's blockchain metadata (address, provider ID, etc.) from the previous gRPC stage.
 * 2. It utilizes the `WalletImplementation` to update the local `VAULT` wallet record.
 * 3. It triggers the final stage of the workflow: publishing the creation completion event.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Data Consistency:** We ensure the vault's metadata is locally indexed before notifying the system of completion.
 * 2. **Scalability:** The Kafka-based chain allows for asynchronous database updates, reducing potential bottlenecks in the gRPC provider service.
 * 3. **Observability:** Logs provide a clear trace of when the vault record was successfully updated with blockchain data.
 */
export default class WalletUpdateVaultWalletConsumer implements IConsumer {
  // Kafka topic for vault wallet record updates.
  public readonly topic: string = walletsUpdateVaultWalletTopic;
  // Schema used to decode the vault blockchain metadata message.
  public readonly schema: string = updateVaultWalletSchema;
  // Schema required to trigger the final completion event publishing.
  public readonly useSchemas: Array<string> = [publishCreationEventSchema];

  /**
   * Main processing logic for record update.
   *
   * @param context Application context.
   * @param payload Incoming data with vault blockchain details.
   * @returns Downstream message to publish completion.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId }, 'Initiating local vault wallet database record update sequence...');

    // Log the update operation for the vault wallet, masking sensitive fields.
    context.logger.debug({ payload: maskData(payload) }, 'Raw update vault wallet request received');

    // Destructure provider details from the payload.
    const { id, providerId, address, network } = payload.payload;

    // Instantiate business logic layer in Consumer mode.
    // This provides a clean interface for database interactions using the current context.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);

    context.logger.debug({ userId, vaultWalletId: id }, 'Executing database update for local VAULT wallet record with blockchain metadata...');

    // Persist the blockchain details (address, provider ID) into the local vault database record.
    await walletImpl.updateLocalWallet(id, providerId, address, network);

    context.logger.info({ userId, vaultWalletId: id }, 'Local vault wallet record successfully updated. Forwarding to final event publication stage.');

    // Forward the process to the final event publication stage.
    return {
      topic: publishCreationEventTopic, // Next step: Signal the end of the entire wallet creation workflow.
      schemaName: publishCreationEventSchema, // Avro schema for the final event.
      payload: {
        vaultWalletId: id, // Pass the ID of the updated vault wallet.
      },
      metadata: payload.metadata, // Carry over headers for tracing.
    };
  }
}
