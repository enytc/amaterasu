// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet'; // Import domain implementation to handle business logic and database persistence.
import { createVaultBlockchainWalletSchema, createVaultWalletSchema } from '@domains/portfolio/wallets/schemas'; // Import schemas for Avro decoding and downstream publishing.
import { walletsCreateVaultBlockchainWalletTopic, walletsCreateVaultWalletTopic } from '@domains/portfolio/wallets/topics'; // Import topics for Kafka routing.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core consumer interfaces for contract enforcement.
import { Context } from '@framework/interfaces/context'; // Import application context for access to logger, database, and system resources.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Import mode to configure the implementation behavior (e.g., Consumer vs. Gateway).
import { WalletType } from '@prisma/client'; // Import Prisma enum to ensure type safety for wallet category definitions.

/**
 * WalletCreateVaultWalletConsumer Class
 *
 * This consumer represents the fifth stage of the wallet creation workflow, responsible for local record persistence of the vault wallet.
 *
 * HOW IT WORKS:
 * 1. It receives a message from the `walletsCreateVaultWalletTopic` after the account wallet is successfully created and updated.
 * 2. It extracts the `user_id` from the message metadata.
 * 3. It utilizes the `WalletImplementation` to create a local `VAULT` wallet record in the database.
 * 4. It publishes a message to `walletsCreateVaultBlockchainWalletTopic` to trigger the blockchain-level vault wallet creation.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Separation of Concerns:** Account and Vault wallets are created in separate stages to allow for independent failure handling and tracking.
 * 2. **Dependency Injection:** The `WalletImplementation` is instantiated with the current `Context`, allowing it to use the shared logger and DB connection.
 * 3. **Workflow Continuity:** By passing the `user_id` through metadata, we maintain a consistent identity across the entire asynchronous chain.
 */
export default class WalletCreateVaultWalletConsumer implements IConsumer {
  // Topic this consumer is subscribed to.
  public readonly topic: string = walletsCreateVaultWalletTopic;
  // Schema name for decoding incoming messages.
  public readonly schema: string = createVaultWalletSchema;
  // List of schemas required for publishing the response message.
  public readonly useSchemas: Array<string> = [createVaultBlockchainWalletSchema];

  /**
   * Main processing handler for the message.
   *
   * @param context Application context.
   * @param payload Incoming Kafka payload.
   * @returns Downstream publication details.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId }, 'Initiating local vault wallet database record creation sequence...');

    // Debug log the incoming event, masking sensitive data.
    context.logger.debug({ payload: maskData(payload) }, 'Raw create vault wallet request received');

    // Instantiate the business logic layer in Consumer mode.
    // This provides a clean interface for database interactions.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);

    context.logger.debug({ userId }, 'Executing database insert for local VAULT wallet record...');

    // Call implementation to persist the wallet record in the local database.
    // We explicitly set the type to VAULT.
    const wallet = await walletImpl.createLocalWallet(userId, WalletType.VAULT);

    context.logger.info({ userId, vaultWalletId: wallet.id }, 'Local vault wallet record successfully created. Forwarding to blockchain provisioning phase.');

    // Forward the process to the blockchain creation stage for the vault.
    return {
      topic: walletsCreateVaultBlockchainWalletTopic, // Next step: Blockchain-side vault wallet creation.
      schemaName: createVaultBlockchainWalletSchema, // Avro schema for the next step.
      payload: {
        vaultWalletId: wallet.id, // ID of the newly created local record.
        type: WalletType.VAULT, // Relay the wallet type to ensure correct KMS provider selection downstream.
      },
      metadata: payload.metadata, // Maintain metadata continuity for tracing and identity.
    };
  }
}
