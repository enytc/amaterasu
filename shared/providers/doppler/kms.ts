// Application imports
import { Context } from '@framework/interfaces/context';
import { IKMSProvider, KMSSecretData, KMSType } from '@shared/adapters/kms/interface';

/**
 * DopplerProvider Class (Mock Implementation)
 *
 * HOW IT WORKS:
 * This is a temporary in-memory mock of the Doppler managed secret service.
 * It stores secrets in a simple Map, allowing the application to function
 * during local development and CI/CD without requiring external connectivity.
 *
 * TODO: Replace with actual Doppler API implementation when infrastructure is ready.
 */
export class DopplerProvider implements IKMSProvider {
  /**
   * Application context for logging.
   */
  private readonly context: Context;

  /**
   * In-memory store for secrets.
   */
  private readonly secrets = new Map<string, KMSSecretData>();

  /**
   * Initializes the Doppler provider.
   *
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * Stores a secret in the mock Doppler store.
   *
   * @param type The scope of the secret (ACCOUNT or VAULT).
   * @param path The specific path/key for the secret.
   * @param data The strictly typed secret data to be stored.
   * @returns A promise resolving when the operation is complete.
   */
  public async storeSecret(type: KMSType, path: string, data: KMSSecretData): Promise<void> {
    const key = `${type}:${path}`;

    this.context.logger.debug({ type, path }, 'MOCK: Storing secret in Doppler');

    // Store in memory
    this.secrets.set(key, data);
  }

  /**
   * Retrieves a secret from the mock Doppler store.
   *
   * @param type The scope of the secret (ACCOUNT or VAULT).
   * @param path The specific path/key for the secret.
   * @returns A promise resolving to the strictly typed secret data.
   */
  public async getSecret(type: KMSType, path: string): Promise<KMSSecretData> {
    const key = `${type}:${path}`;

    this.context.logger.debug({ type, path }, 'MOCK: Retrieving secret from Doppler');

    const secret = this.secrets.get(key);

    if (!secret) {
      this.context.logger.error({ type, path }, 'MOCK: Doppler secret not found');
      throw new Error(`MOCK: Doppler secret not found at ${type}/${path}`);
    }

    return secret;
  }
}
