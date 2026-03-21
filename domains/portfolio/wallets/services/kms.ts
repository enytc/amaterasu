// Module imports
import { KMSImplementation } from '@domains/portfolio/wallets/implementations/kms'; // WHY: Business logic implementation for KMS operations.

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
  };
}
