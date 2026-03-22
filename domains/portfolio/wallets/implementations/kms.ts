// Module imports
import { IKMSProvider, KMSType, KMSSecretData } from '@shared/adapters/kms/interface'; // WHY: Contract for hardware-backed secret storage.
import { createKMSProvider } from '@shared/adapters/kms/factory'; // WHY: Factory to instantiate secure key management adapters.

// Application imports
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base logic and mode classification.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.

/**
 * KMSImplementation
 *
 * Exposes core cryptographic operations (Encryption/Decryption) utilizing the configured KMS Provider.
 *
 * HOW IT WORKS:
 * 1. Initializes the underlying KMS provider (e.g., Infisical, AWS) using the factory.
 * 2. Delegates high-level envelope encryption request models onto provider-specific methods.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Loose Coupling:** Allows different upstream domains (or gRPC handlers) to consume KMS-backed symmetric encryption without coupling directly to `@shared/adapters`.
 */
export class KMSImplementation extends Implementation<Context> {
  private kmsProvider: IKMSProvider;

  /**
   * constructor
   * HOW: Initializes the KMS provider adapter using the application context.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);
    this.kmsProvider = createKMSProvider(this.context);
  }

  /**
   * encrypt
   * HOW: Delegates symmetric encryption to the KMS provider.
   *
   * @param data The JSON-like dictionary payload to encrypt.
   * @returns Ciphertext string.
   */
  public async encrypt(data: Record<string, string>): Promise<string> {
    this.context.logger.info('KMS Implementation: Encrypting data payload...');
    return await this.kmsProvider.encrypt(data);
  }

  /**
   * decrypt
   * HOW: Delegates symmetric decryption to the KMS provider.
   *
   * @param ciphertext The encrypted string to restore.
   * @returns Decrypted Record containing original key-values.
   */
  public async decrypt(ciphertext: string): Promise<Record<string, string>> {
    this.context.logger.info('KMS Implementation: Decrypting ciphertext payload...');
    return await this.kmsProvider.decrypt(ciphertext);
  }

  /**
   * storeSecret
   * HOW: Delegates secret storage to the KMS provider.
   */
  public async storeSecret(userId: string, type: KMSType, data: KMSSecretData): Promise<void> {
    this.context.logger.info({ userId, type }, 'KMS Implementation: Storing secret...');
    await this.kmsProvider.storeSecret(userId, type, data);
  }

  /**
   * getSecret
   * HOW: Delegates secret retrieval to the KMS provider.
   */
  public async getSecret(userId: string, type: KMSType): Promise<KMSSecretData> {
    this.context.logger.info({ userId, type }, 'KMS Implementation: Retrieving secret...');
    return await this.kmsProvider.getSecret(userId, type);
  }
}
