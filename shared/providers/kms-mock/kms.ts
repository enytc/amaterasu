// Application imports
import { Context } from '@framework/interfaces/context';
import { IKMSProvider, KMSSecretData, KMSType } from '@shared/adapters/kms/interface';

/**
 * KMSMockProvider Class
 *
 * An in-memory implementation of the IKMSProvider for local development and testing.
 * This avoids the need for a running Vault instance while still providing a functional
 * interface for secret management.
 *
 * NOTE: Data is NOT persistent across application restarts.
 */
export class KMSMockProvider implements IKMSProvider {
  /**
   * Application context for logging.
   */
  private readonly context: Context;

  /**
   * In-memory store for secrets.
   * Structure: { type: { path: { key: value } } }
   */
  private readonly store: Map<string, Map<string, KMSSecretData>>;

  /**
   * Initializes the KMS mock provider.
   *
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;
    this.store = new Map();
  }

  /**
   * Stores a secret in the in-memory store.
   *
   * @param type The scope of the secret (accounts or vaults).
   * @param path The specific path/key for the secret.
   * @param data The key-value pairs to store.
   * @returns A promise resolving when the operation is complete.
   */
  public async storeSecret(type: KMSType, path: string, data: KMSSecretData): Promise<void> {
    this.context.logger.debug({ type, path }, '[KMSMock] Storing secret');

    if (!this.store.has(type)) {
      this.store.set(type, new Map());
    }

    const typeMap = this.store.get(type)!;

    // KV-v2 patch behavior simulation: Merge with existing data if present
    const existing = typeMap.get(path) || {};
    typeMap.set(path, { ...existing, ...data });
  }

  /**
   * Retrieves a secret from the in-memory store.
   *
   * @param type The scope of the secret (accounts or vaults).
   * @param path The specific path/key for the secret.
   * @returns A promise resolving to the stored key-value pairs.
   * @throws Error if the secret is not found (simulating Vault 404).
   */
  public async getSecret(type: KMSType, path: string): Promise<KMSSecretData> {
    this.context.logger.debug({ type, path }, '[KMSMock] Retrieving secret');

    const typeMap = this.store.get(type);
    const secret = typeMap?.get(path);

    if (!secret) {
      this.context.logger.error({ type, path }, '[KMSMock] Secret not found');
      throw new Error(`KMS API error 404: {"errors":["secret not found at ${type}/${path}"]}`);
    }

    return secret;
  }
}
