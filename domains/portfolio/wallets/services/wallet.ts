// Module imports
import { WalletGroupType } from '@prisma/client';

// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet';
import { Context } from '@framework/interfaces/context';
import { IGrpcService } from '@framework/interfaces/grpc';
import { ImplementationMode } from '@framework/interfaces/implementation';
import { KMSType } from '@shared/adapters/kms/interface';

/**
 * WalletService Class
 *
 * HOW IT WORKS:
 * Acts as a gRPC wrapper around the WalletImplementation business logic.
 * It handles the mapping between gRPC numeric enums and internal string-based domain types.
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
     * Proxies the wallet group creation request to the WalletImplementation.
     */
    CreateWalletGroup: async (context: Context, request: any) => {
      context.logger.info({ type: request.type }, 'gRPC: CreateWalletGroup called');

      // 1. Map gRPC numeric enums to internal domain types
      const type = request.type === 0 ? WalletGroupType.ACCOUNT : WalletGroupType.VAULT;

      // 2. Instantiate implementation and execute
      const walletImpl = new WalletImplementation(ImplementationMode.gRPC, context);
      const result = await walletImpl.createWalletGroup(type);

      // 3. Return response mapped to proto fields
      // If result is null, return empty string or handle accordingly.
      return {
        id: result || '',
      };
    },

    /**
     * Proxies the wallet creation request to the WalletImplementation.
     */
    CreateBlockchainWallet: async (context: Context, request: any) => {
      context.logger.info({ externalId: request.external_id }, 'gRPC: CreateBlockchainWallet called');

      // 1. Map gRPC numeric enums to internal domain types
      const type = request.type === 0 ? WalletGroupType.ACCOUNT : WalletGroupType.VAULT;
      const kmsType = request.kms_type === 0 ? KMSType.ACCOUNT : KMSType.VAULT;

      // 2. Instantiate implementation and execute
      const walletImpl = new WalletImplementation(ImplementationMode.gRPC, context);
      const result = await walletImpl.createBlockchainWallet(request.external_id, type, kmsType);

      // 3. Return response mapped to proto fields
      return {
        id: result.id,
        public_address: result.publicAddress,
        network: result.network,
      };
    },
  };
}
