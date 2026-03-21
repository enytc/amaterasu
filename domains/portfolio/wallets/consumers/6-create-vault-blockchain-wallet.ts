// Application imports
import { createVaultBlockchainWalletSchema, updateVaultWalletSchema } from '@domains/portfolio/wallets/schemas'; // Import schemas for Avro decoding and downstream publishing of vault blockchain details.
import { walletsRpcTarget, walletsServiceName, kmsRpcTarget, kmsServiceName } from '@domains/portfolio/wallets/services'; // Import gRPC connection details (gateway target and service identifier).
import { walletsCreateVaultBlockchainWalletTopic, walletsUpdateVaultWalletTopic } from '@domains/portfolio/wallets/topics'; // Import topics to define the Kafka pipeline for vault creation.
import { createGrpcClient } from '@framework/helpers/create-grpc-client'; // Import factory to instantiate a promisified, deadline-aware gRPC client.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for SOC2/security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core consumer interfaces for interface contract enforcement.
import { Context } from '@framework/interfaces/context'; // Import application context for logger and infrastructure access.
import { WalletGroupType } from '@prisma/client'; // Import Prisma enums for type-safe wallet category matching.

/**
 * gRPC Client Singleton Promise
 *
 * HOW IT WORKS:
 * This IIFE (Immediately Invoked Function Expression) creates a singleton instance of the gRPC client
 * specifically for the `WalletService` during module initialization.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Resource Efficiency:** We avoid parsing proto files and establishing new TCP/HTTP2 channels for every Kafka message.
 * 2. **Shared State:** All concurrent `processMessage` calls share the same underlying gRPC channel, which is inherently multiplexed.
 * 3. **Startup Performance:** Initialization happens once, ensuring minimal latency for subsequent message processing.
 */
const clientPromise = (async () => {
  // Use gRPC client to handle provider interaction via the WalletService.
  return await createGrpcClient<any>({
    protoPath: 'domains.portfolio.wallets.protos.wallet', // Path to the proto file.
    target: walletsRpcTarget, // DNS or IP of the microservice.
    serviceName: walletsServiceName, // Specific service to bind to.
  });
})();

const kmsClientPromise = (async () => {
  // Use KMS gRPC client to handle symmetric encryption operations.
  return await createGrpcClient<any>({
    protoPath: 'domains.portfolio.wallets.protos.kms', // Path to the proto definition.
    target: kmsRpcTarget,
    serviceName: kmsServiceName,
  });
})();

/**
 * WalletCreateVaultBlockchainWalletConsumer Class
 *
 * This consumer represents the sixth stage of the workflow, interacting with the external provider to create the vault's blockchain wallet.
 *
 * HOW IT WORKS:
 * 1. It receives the `vaultWalletId` from the previous local persistence step.
 * 2. It awaits the `clientPromise` to obtain the shared gRPC client.
 * 3. It executes the `CreateBlockchainWallet` RPC, tagging it for the `VAULT` type.
 * 4. It publishes the blockchain metadata (address, network) to the update topic.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Modularity:** The blockchain-agnostic wallet service is triggered by this specialized consumer.
 * 2. **Type Safety:** Explicit mapping of `WalletGroupType` to proto-compatible integers ensures correct provider behavior.
 * 3. **Observability:** Detailed logs allow tracking the latency and result of external provider interactions.
 */
export default class WalletCreateVaultBlockchainWalletConsumer implements IConsumer {
  // Kafka topic for the vault blockchain creation stage.
  public readonly topic: string = walletsCreateVaultBlockchainWalletTopic;
  // Schema for decoding the incoming vault creation message.
  public readonly schema: string = createVaultBlockchainWalletSchema;
  // Schema required for publishing the resulting provider metadata.
  public readonly useSchemas: Array<string> = [updateVaultWalletSchema];

  /**
   * Message processing logic for vault gRPC interaction.
   *
   * @param context Application context.
   * @param payload Kafka message payload and metadata.
   * @returns Downstream message with blockchain details.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId }, 'Initiating external provider vault blockchain wallet provisioning sequence...');

    // Log the execution of the vault blockchain creation logic.
    context.logger.debug({ payload: maskData(payload) }, 'Raw create vault blockchain wallet request received');

    // Extract identifiers and types from the payload.
    const { vaultWalletId, type } = payload.payload;

    context.logger.info({ userId, vaultWalletId }, 'Executing CreateBlockchainWallet gRPC request to external provider for VAULT tier...');

    // Await the singleton client instance.
    const client = await clientPromise;

    // Call the external gRPC Wallet Service to provision the blockchain address.
    const wallet = await client.CreateBlockchainWallet({
      external_id: vaultWalletId, // Map local ID to the provider's reference.
      type: type === WalletGroupType.ACCOUNT ? 0 : 1, // 1 for VAULT in the provider's enum.
      user_id: userId, // Ensure cryptographic linkage to the specific user.
    });

    // Call KMS to encrypt returning keys.
    const kmsClient = await kmsClientPromise;
    const kmsResult = await kmsClient.Encrypt({
      data: {
        accessKey: wallet.access_key,
        recoveryKey: wallet.recovery_key,
      },
    });

    context.logger.info(
      { userId, vaultWalletId, providerId: wallet.id, network: wallet.network },
      'External provider successfully provisioned the vault blockchain wallet. Forwarding to local update phase.',
    );

    // Return the response to update the local vault record with blockchain data.
    return {
      topic: walletsUpdateVaultWalletTopic, // Next step: Update the local record with provider metadata.
      schemaName: updateVaultWalletSchema, // Schema for the update payload.
      payload: {
        id: vaultWalletId, // Local record ID.
        providerId: wallet.id, // ID returned by the provider.
        address: wallet.public_address, // Public blockchain address.
        network: wallet.network, // Transaction network (e.g., MAINNET).
        encryptedVaultWalletData: kmsResult.ciphertext, // Encrypted keys.
      },
      metadata: payload.metadata, // Maintain context continuity.
    };
  }
}
