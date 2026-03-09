// Module imports
import { WalletGroupType } from '@prisma/client'; // WHY: Database types for strict wallet categorization.

// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet'; // WHY: Business logic implementation for wallet operations.
import { Context } from '@framework/interfaces/context'; // WHY: Global dependency container.
import { IGrpcService } from '@framework/interfaces/grpc'; // WHY: Contract for internal gRPC service definitions.
import { ImplementationMode } from '@framework/interfaces/implementation'; // WHY: Mode classification (gRPC vs Consumer).
import { KMSType } from '@shared/adapters/kms/interface'; // WHY: Scope identifiers for key management operations.

/**
 * WalletService
 *
 * gRPC Service implementation for the Wallets domain.
 *
 * HOW IT WORKS:
 * Acts as a lightweight proxy between internal system components (CLI, Tasks) and the domain logic.
 * Enforces strict type mapping between external gRPC definitions and internal Prisma/Shared enums.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Separation of Concerns:** External clients only see the gRPC interface, allowing the internal implementation to evolve independently.
 * **High Performance:** gRPC provides a low-latency transport for system-level operations like wallet creation sagas.
 */
export default class WalletService implements IGrpcService {
  public readonly name: string = 'WalletService';
  public readonly useProtos: Array<string> = ['domains.portfolio.wallets.protos.wallet'];
  public readonly useSchemas: Array<string> = [];
  public readonly requireDatabase?: boolean = true;
  public readonly requireMemoryDatabase?: boolean = false;
  public readonly requireDataStreaming?: boolean = false;

  public readonly handlers = {
    /**
     * CreateWalletGroup
     *
     * HOW IT WORKS:
     * 1. Maps the gRPC numeric 'type' to our internal 'WalletGroupType'.
     * 2. Delegates the synchronization and persistence to 'WalletImplementation'.
     *
     * WHY: Centralizes the initialization logic for multi-tenant wallet tiers.
     */
    CreateWalletGroup: async (context: Context, request: any) => {
      context.logger.info({ type: request.type }, 'gRPC: CreateWalletGroup called');

      // 1. Enum Mapping.
      // WHY: Maps proto numeric enums to internal string-based business constants.
      const type = request.type === 0 ? WalletGroupType.ACCOUNT : WalletGroupType.VAULT;

      const walletImpl = new WalletImplementation(ImplementationMode.gRPC, context);
      const result = await walletImpl.createWalletGroup(type);

      return {
        id: result || '',
      };
    },

    /**
     * CreateBlockchainWallet
     *
     * HOW IT WORKS:
     * 1. Resolves cryptographic parameters from the gRPC request.
     * 2. Triggers the secure multi-chain wallet creation pipeline.
     *
     * WHY: Gateway for the KMS worker to interact with our domain logic via gRPC.
     */
    CreateBlockchainWallet: async (context: Context, request: any) => {
      context.logger.info({ externalId: request.external_id }, 'gRPC: CreateBlockchainWallet called');

      // 1. Parameter Resolution.
      const type = request.type === 0 ? WalletGroupType.ACCOUNT : WalletGroupType.VAULT;
      const kmsType = request.kms_type === 0 ? KMSType.ACCOUNT : KMSType.VAULT;
      const userId = request.user_id;

      const walletImpl = new WalletImplementation(ImplementationMode.gRPC, context);
      const result = await walletImpl.createBlockchainWallet(request.external_id, type, kmsType, userId);

      return {
        id: result.id,
        public_address: result.publicAddress,
        network: result.network,
      };
    },
  };
}
