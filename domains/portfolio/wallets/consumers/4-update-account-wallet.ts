// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet'; // Import domain implementation to handle persistence of provider-returned data.
import { createVaultWalletSchema, updateAccountWalletSchema } from '@domains/portfolio/wallets/schemas'; // Import schemas for input decoding and output encoding.
import { walletsCreateVaultWalletTopic, walletsUpdateAccountWalletTopic } from '@domains/portfolio/wallets/topics'; // Import topics to define the Kafka stage transitions.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core interfaces for Kafka consumer implementation.
import { Context } from '@framework/interfaces/context'; // Import application context for logger and DB access.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Import mode to set implementation behavior.

/**
 * WalletUpdateAccountWalletConsumer Class
 *
 * This consumer is responsible for updating the local database record with the data returned by the blockchain provider.
 *
 * HOW IT WORKS:
 * 1. It receives the blockchain metadata (address, provider ID, etc.) from the previous gRPC stage.
 * 2. It utilizes the `WalletImplementation` to update the local `ACCOUNT` wallet record.
 * 3. It triggers the next phase of the workflow: creating a `VAULT` wallet for the user.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Data Integrity:** Ensuring the local record matches the blockchain state before moving to the vault creation.
 * 2. **Chain of Responsibility:** By separating the update from the gRPC call, we can retry database updates independently of the provider interaction.
 * 3. **Workflow Orchestration:** This consumer effectively handles the transition between ‘Account Wallet’ completion and ‘Vault Wallet’ initiation.
 */
export default class WalletUpdateAccountWalletConsumer implements IConsumer {
  // Kafka topic for account wallet record updates.
  public readonly topic: string = walletsUpdateAccountWalletTopic;
  // Schema used to decode the blockchain metadata message.
  public readonly schema: string = updateAccountWalletSchema;
  // Schema required to trigger the vault wallet creation stage.
  public readonly useSchemas: Array<string> = [createVaultWalletSchema];

  /**
   * Main processing logic for record update.
   *
   * @param context Application context.
   * @param payload Incoming data with blockchain details.
   * @returns Downstream message to start vault creation.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId }, 'Initiating local account wallet database record update sequence...');

    // Log the update operation, masking sensitive fields.
    context.logger.debug({ payload: maskData(payload) }, 'Raw update account wallet request received');

    // Destructure provider details from the payload.
    const { id, providerId, address, network } = payload.payload;

    // Instantiate business logic layer in Consumer mode.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);

    context.logger.debug({ userId, walletId: id }, 'Executing database update for local ACCOUNT wallet record with blockchain metadata...');

    // Persist the blockchain details (address, provider ID) into the local database record.
    const wallet = await walletImpl.updateLocalWallet(id, providerId, address, network);

    context.logger.info({ userId, walletId: wallet.id }, 'Local account wallet record successfully updated. Forwarding to vault wallet creation phase.');

    // Forward the process to create the user's secondary (vault) wallet.
    return {
      topic: walletsCreateVaultWalletTopic, // Next step: Local vault wallet record creation.
      schemaName: createVaultWalletSchema, // Avro schema for the next step.
      payload: {
        accountWalletId: wallet.id, // Reference to the completed account wallet.
      },
      metadata: payload.metadata, // Carry over headers for tracing.
    };
  }
}
