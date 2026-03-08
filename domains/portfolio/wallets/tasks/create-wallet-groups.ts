// Application imports
import { walletsRpcTarget, walletsServiceName } from '@domains/portfolio/wallets/services'; // WHY: gRPC discovery metadata for the wallet service.
import { createGrpcClient } from '@framework/helpers/create-grpc-client'; // WHY: Framework helper to instantiate promisified gRPC channels.
import { Context } from '@framework/interfaces/context'; // WHY: Global dependency container for logging and gRPC clients.
import { ITask } from '@framework/interfaces/task'; // WHY: Contract for long-running system initialization tasks.

/**
 * WalletGroupCreationTask
 *
 * System-initialization task responsible for bootstrapping the required wallet infrastructure.
 *
 * HOW IT WORKS:
 * 1. Instantiates a gRPC client for the internal 'WalletService'.
 * 2. Sequentially triggers the creation of 'ACCOUNT' and 'VAULT' groups.
 * 3. Delegates the heavy lifting (Magic/KMS coordination) to the service layer.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Centralized Governance:** By using a task to initialize groups, we ensure that the system foundation is ready before users attempt to Register/Login.
 * **Fail-Safe Processing:** Individual try/catch blocks for each group allow the task to partially succeed if one group already exists.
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
   * handler
   *
   * HOW IT WORKS:
   * Orchestrates the gRPC calls to verify and create the foundational wallet groups.
   */
  public async handler(context: Context): Promise<void> {
    context.logger.info('Starting wallet group creation task...');

    // 1. gRPC Client Creation.
    const client = await createGrpcClient({
      protoPath: 'domains.portfolio.wallets.protos.wallet',
      target: walletsRpcTarget,
      serviceName: walletsServiceName,
    });

    // 2. Bootstrap ACCOUNT tier.
    context.logger.info('Bootstrapping "ACCOUNT" tier...');
    try {
      const accountResult = await client.CreateWalletGroup({ type: 0 }); // HOW: 0 = ACCOUNT in proto.
      context.logger.info({ id: accountResult.id }, 'ACCOUNT tier ready');
    } catch (error) {
      // WHY: Warn instead of throw to allow the task to proceed if the group is already registered.
      context.logger.warn({ error }, 'Failed to bootstrap ACCOUNT tier (likely exists)');
    }

    // 3. Bootstrap VAULT tier.
    context.logger.info('Bootstrapping "VAULT" tier...');
    try {
      const vaultResult = await client.CreateWalletGroup({ type: 1 }); // HOW: 1 = VAULT in proto.
      context.logger.info({ id: vaultResult.id }, 'VAULT tier ready');
    } catch (error) {
      context.logger.warn({ error }, 'Failed to bootstrap VAULT tier (likely exists)');
    }

    context.logger.info('Wallet group infrastructure readiness check finished');
  }
}
