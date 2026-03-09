// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet'; // Import domain implementation to handle business logic and database persistence.
import { createAccountBlockchainWalletSchema, createAccountWalletSchema } from '@domains/portfolio/wallets/schemas'; // Import schemas for Avro decoding and downstream publishing.
import { walletsCreateAccountBlockchainWalletTopic, walletsCreateAccountWalletTopic } from '@domains/portfolio/wallets/topics'; // Import topics for Kafka routing.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core consumer interfaces for contract enforcement.
import { Context } from '@framework/interfaces/context'; // Import application context for access to logger, database, and system resources.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Import mode to configure the implementation behavior (e.g., Consumer vs. Gateway).
import { WalletType } from '@prisma/client'; // Import Prisma enum to ensure type safety for wallet category definitions.

/**
 * WalletCreateAccountWalletConsumer Class
 *
 * This consumer represents the second stage of the wallet creation workflow, responsible for local record persistence.
 *
 * HOW IT WORKS:
 * 1. It receives a message from the `walletsCreateAccountWalletTopic`.
 * 2. It extracts the `user_id` from the message metadata.
 * 3. It utilizes the `WalletImplementation` to create a local `ACCOUNT` wallet record in the database.
 * 4. It publishes a message to `walletsCreateAccountBlockchainWalletTopic` to trigger the blockchain-level wallet creation.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Atomicity:** By creating the local record first, we ensure we have a reference ID to associate with the provider's wallet later.
 * 2. **Dependency Injection:** The `WalletImplementation` is instantiated with the current `Context`, allowing it to use the shared logger and DB connection.
 * 3. **Resilience:** If the local creation fails, the message is retried by Kafka without affecting the external provider (blockchain).
 */
export default class WalletCreateAccountWalletConsumer implements IConsumer {
  // Topic this consumer is subscribed to.
  public readonly topic: string = walletsCreateAccountWalletTopic;
  // Schema name for decoding incoming messages.
  public readonly schema: string = createAccountWalletSchema;
  // List of schemas required for publishing the response message.
  public readonly useSchemas: Array<string> = [createAccountBlockchainWalletSchema];

  /**
   * Main processing handler for the message.
   *
   * @param context Application context.
   * @param payload Incoming Kafka payload.
   * @returns Downstream publication details.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId }, 'Initiating local account wallet database record creation sequence...');

    // Debug log the incoming event, masking sensitive data.
    context.logger.debug({ payload: maskData(payload) }, 'Raw create account wallet request received');

    // Instantiate the business logic layer in Consumer mode.
    // This provides a clean interface for database interactions.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);

    context.logger.debug({ userId }, 'Executing database insert for local ACCOUNT wallet record...');

    // Call implementation to persist the wallet record in the local database.
    // We explicitly set the type to ACCOUNT.
    const wallet = await walletImpl.createLocalWallet(userId, WalletType.ACCOUNT);

    context.logger.info({ userId, walletId: wallet.id }, 'Local account wallet record successfully created. Forwarding to blockchain provisioning phase.');

    // Forward the process to the blockchain creation stage.
    return {
      topic: walletsCreateAccountBlockchainWalletTopic, // Next step: Blockchain-side wallet creation.
      schemaName: createAccountBlockchainWalletSchema, // Avro schema for the next step.
      payload: {
        accountWalletId: wallet.id, // ID of the newly created local record.
        type: WalletType.ACCOUNT, // Relay the wallet type to ensure correct KMS provider selection downstream.
      },
      metadata: payload.metadata, // Maintain metadata continuity for tracing and identity.
    };
  }
}
