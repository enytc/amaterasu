// Application imports
import { createAccountBlockchainWalletSchema, updateAccountWalletSchema } from '@domains/portfolio/wallets/schemas'; // Import schemas for Avro decoding of input and encoding of output.
import { walletsRpcTarget, walletsServiceName, kmsRpcTarget, kmsServiceName } from '@domains/portfolio/wallets/services'; // Import gRPC connection details (gateway target and service name).
import { walletsCreateAccountBlockchainWalletTopic, walletsUpdateAccountWalletTopic } from '@domains/portfolio/wallets/topics'; // Import topics to define the Kafka pipeline stage.
import { createGrpcClient } from '@framework/helpers/create-grpc-client'; // Import factory to create a Promisified, deadline-aware gRPC client.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core interfaces for the Kafka consumer contract.
import { Context } from '@framework/interfaces/context'; // Import application context for logger and resource access.
import { WalletGroupType } from '@prisma/client'; // Import Prisma enums for type-safe wallet category matching.

/**
 * gRPC Client Singleton Promise
 *
 * HOW IT WORKS:
 * This IIFE (Immediately Invoked Function Expression) creates a singleton instance of the gRPC client
 * when the module is first loaded by the Node.js runtime.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Performance:** Protos are loaded and parsed only once at startup, rather than on every message.
 * 2. **Efficiency:** Reusing the gRPC channel prevents the overhead of repeated TCP/HTTP2 handshakes.
 * 3. **Concurrency:** Since it returns a promise, multiple concurrent message processings will wait for the same initialization.
 */
const clientPromise = (async () => {
  // Instantiate the gRPC client using the centralized framework helper.
  return await createGrpcClient<any>({
    protoPath: 'domains.portfolio.wallets.protos.wallet', // Path to the proto definition.
    target: walletsRpcTarget, // Distributed DNS or local address of the wallet service.
    serviceName: walletsServiceName, // The specific service definition within the proto.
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
 * WalletCreateAccountBlockchainWalletConsumer Class
 *
 * This consumer is responsible for interacting with the external gRPC Wallet Service to create the actual blockchain wallet.
 *
 * HOW IT WORKS:
 * 1. It receives the `accountWalletId` from the previous stage.
 * 2. It awaits the `clientPromise` to get the gRPC client instance.
 * 3. It calls the `CreateBlockchainWallet` RPC method, mapping the application types to provider-specific request parameters.
 * 4. It forwards the resulting blockchain details (address, network, provider ID) to the next update stage.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Isolation:** The core wallet provider logic resides in a separate service; this consumer acts as a bridge.
 * 2. **Error Handling:** gRPC-level failures are caught and can be retried via Kafka's standard consumer retry mechanism.
 * 3. **Consistency:** Using the same singleton pattern as other providers ensures predictable memory and connection usage.
 */
export default class WalletCreateAccountBlockchainWalletConsumer implements IConsumer {
  // Kafka topic for the blockchain creation stage.
  public readonly topic: string = walletsCreateAccountBlockchainWalletTopic;
  // Schema for decoding the account wallet creation trigger.
  public readonly schema: string = createAccountBlockchainWalletSchema;
  // Schema required for publishing the resulting blockchain metadata.
  public readonly useSchemas: Array<string> = [updateAccountWalletSchema];

  /**
   * Message processing logic for gRPC interaction.
   *
   * @param context Application context.
   * @param payload Input parameters from Kafka.
   * @returns Downstream message with blockchain details.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId }, 'Initiating external provider account blockchain wallet provisioning sequence...');

    // Log the initiation of the blockchain creation process.
    context.logger.debug({ payload: maskData(payload) }, 'Raw create account blockchain wallet request received');

    // Destructure necessary IDs and types from the payload.
    const { accountWalletId, type } = payload.payload;

    context.logger.info({ userId, accountWalletId }, 'Executing CreateBlockchainWallet gRPC request to external provider...');

    // Await the singleton client. This is extremely fast after the first message.
    const client = await clientPromise;

    // Call the external Wallet Service via gRPC.
    const wallet = await client.CreateBlockchainWallet({
      external_id: accountWalletId, // Map our local ID to the provider's external reference.
      type: type === WalletGroupType.ACCOUNT ? 0 : 1, // 0 for ACCOUNT, 1 for VAULT in the current proto definition.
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
      { userId, accountWalletId, providerId: wallet.id, network: wallet.network },
      'External provider successfully provisioned the account blockchain wallet. Forwarding to local update phase.',
    );

    // Return the response to update the local record with the new blockchain information.
    return {
      topic: walletsUpdateAccountWalletTopic, // Next step: Update the local database with provider details.
      schemaName: updateAccountWalletSchema, // Schema for the update payload.
      payload: {
        id: accountWalletId, // Local record ID.
        providerId: wallet.id, // ID returned by the wallet provider.
        address: wallet.public_address, // The generated blockchain public address.
        network: wallet.network, // The network the wallet was created on (e.g., MAINNET, TESTNET).
        encryptedAccountWalletData: kmsResult.ciphertext, // Encrypted keys.
      },
      metadata: payload.metadata, // Maintain context continuity.
    };
  }
}
