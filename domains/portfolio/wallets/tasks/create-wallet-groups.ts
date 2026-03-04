// Application imports
import { ITask } from '@framework/interfaces/task'; // Contract for one-off background tasks.
import { Context } from '@framework/interfaces/context'; // Application context containing dependency injection.
import { createGrpcClient } from '@framework/helpers/create-grpc-client'; // Helper for internal gRPC communication.
import { walletsRpcTarget, walletsServiceName } from '@domains/portfolio/wallets/services'; // Metadata for the wallets service.

/**
 * WalletGroupCreationTask Class
 *
 * This task is responsible for initializing the system with default wallet groups.
 * It ensures that both 'ACCOUNT' and 'VAULT' wallet groups are created in the provider
 * and the local database.
 */
export default class WalletGroupCreationTask implements ITask {
  /**
   * Flag indicating this task does not need direct access to the SQL database.
   * It delegates persistence to the WalletService via gRPC.
   */
  public readonly requireDatabase: boolean = false;

  /**
   * Flag indicating this task does not publish events to Kafka.
   */
  public readonly requireDataStreaming: boolean = false;

  /**
   * List of schemas required (none for this task).
   */
  public readonly useSchemas: Array<string> = [];

  /**
   * Task execution logic.
   * Connects to the WalletService and triggers the creation of the default wallet groups.
   *
   * @param context The application context enriched with logger.
   */
  public async handler(context: Context): Promise<void> {
    context.logger.info('Starting wallet group creation task...');

    // 1. Create a gRPC client for the WalletService.
    // We use the internal service target defined in the domain metadata.
    const client = await createGrpcClient({
      protoPath: 'domains.portfolio.wallets.protos.wallet',
      target: walletsRpcTarget,
      serviceName: walletsServiceName,
    });

    // 2. Create the 'ACCOUNT' wallet group.
    // In the proto definition, WalletGroupType.ACCOUNT maps to numeric 0.
    context.logger.info('Creating "ACCOUNT" wallet group...');
    try {
      const accountResult = await client.CreateWalletGroup({ type: 0 });
      context.logger.info({ id: accountResult.id }, 'ACCOUNT wallet group processed');
    } catch (error) {
      context.logger.warn({ error }, 'Failed to process ACCOUNT wallet group (it might already exist)');
    }

    // 3. Create the 'VAULT' wallet group.
    // In the proto definition, WalletGroupType.VAULT maps to numeric 1.
    context.logger.info('Creating "VAULT" wallet group...');
    try {
      const vaultResult = await client.CreateWalletGroup({ type: 1 });
      context.logger.info({ id: vaultResult.id }, 'VAULT wallet group processed');
    } catch (error) {
      context.logger.warn({ error }, 'Failed to process VAULT wallet group (it might already exist)');
    }

    context.logger.info('Wallet group creation task finished');
  }
}
