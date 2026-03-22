// Module imports
import { KMSImplementation } from '@domains/portfolio/wallets/implementations/kms'; // WHY: Business logic implementation for KMS operations.
import { KMSType, KMSSecretData } from '@shared/adapters/kms/interface'; // WHY: Interfaces for key management structures.

// Application imports
import { Context } from '@framework/interfaces/context'; // WHY: Global dependency container.
import { IGrpcService } from '@framework/interfaces/grpc'; // WHY: Contract for internal gRPC service definitions.
import { ImplementationMode } from '@framework/interfaces/implementation'; // WHY: Mode classification.

/**
 * KmsService
 *
 * gRPC Service implementation for KMS Symmetric Operations.
 *
 * HOW IT WORKS:
 * Proxy between absolute node clients and the underlying cryptographic implementations.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Safety Boundary:** Ensures keys/tokens do not traverse REST layers unmasked; gRPC provides typed safety for maps.
 */
export default class KmsService implements IGrpcService {
  public readonly name: string = 'KmsService';
  public readonly useProtos: Array<string> = ['domains.portfolio.wallets.protos.kms'];
  public readonly useSchemas: Array<string> = [];
  public readonly requireDatabase?: boolean = false; // WHY: Stateless operation.
  public readonly requireMemoryDatabase?: boolean = false;
  public readonly requireDataStreaming?: boolean = false;

  public readonly handlers = {
    /**
     * Encrypt
     * HOW: Maps the gRPC dynamic wrapper (map) to internal implementation layout.
     */
    Encrypt: async (context: Context, request: any) => {
      context.logger.info('gRPC: Encrypt called');
      const kmsImpl = new KMSImplementation(ImplementationMode.gRPC, context);
      const result = await kmsImpl.encrypt(request.data);

      return {
        ciphertext: result,
      };
    },

    /**
     * Decrypt
     * HOW: Restores dynamic map from safe ciphertext.
     */
    Decrypt: async (context: Context, request: any) => {
      context.logger.info('gRPC: Decrypt called');
      const kmsImpl = new KMSImplementation(ImplementationMode.gRPC, context);
      const result = await kmsImpl.decrypt(request.ciphertext);

      return {
        data: result,
      };
    },

    /**
     * StoreSecret
     * HOW: Maps gRPC parameters to internal secret data structure.
     */
    StoreSecret: async (context: Context, request: any) => {
      context.logger.info('gRPC: StoreSecret called');
      const kmsImpl = new KMSImplementation(ImplementationMode.gRPC, context);
      
      const data: KMSSecretData = {
        accessKey: request.data?.access_key,
        recoveryKey: request.data?.recovery_key,
        encryptionContext: request.data?.encryption_context,
      };

      const type = request.type === 0 ? KMSType.ACCOUNT : KMSType.VAULT;

      await kmsImpl.storeSecret(request.user_id, type, data);

      return {};
    },

    /**
     * GetSecret
     * HOW: Retrieves secret and maps back to gRPC response layout.
     */
    GetSecret: async (context: Context, request: any) => {
      context.logger.info('gRPC: GetSecret called');
      const kmsImpl = new KMSImplementation(ImplementationMode.gRPC, context);
      
      const type = request.type === 0 ? KMSType.ACCOUNT : KMSType.VAULT;
      const result = await kmsImpl.getSecret(request.user_id, type);

      return {
        data: {
          access_key: result.accessKey || '',
          recovery_key: result.recoveryKey || '',
          encryption_context: result.encryptionContext || '',
        },
      };
    },
  };
}
