// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context.
import { IKMSProvider, KMSSecretData, KMSType } from '@shared/adapters/kms/interface'; // KMS contracts and types.

/**
 * DopplerProvider
 *
 * Concrete implementation of the 'IKMSProvider' contract using Doppler.
 *
 * HOW IT WORKS:
 * Currently implemented as a high-performance in-memory mock to facilitate local development.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Developer Agility:** Allows the team to build wallet/vault logic without waiting for the full production KMS infrastructure.
 * 2. **Contract Safety:** Strictly adheres to the 'IKMSProvider' interface to ensure a seamless swap once the real API integration is added.
 *
 * [!] NOTE: This provider is currently in a MOCK state and should be updated for production Readiness.
 */
export class DopplerProvider implements IKMSProvider {
  private readonly context: Context; // Ref to the global context for logging.
  private readonly secrets = new Map<string, KMSSecretData>(); // In-memory secret storage.

  /**
   * constructor
   * WHY: Injects context to ensure all mock operations are traceable and observable.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * storeSecret
   *
   * Persists a sensitive secret payload to the internal mock store.
   *
   * HOW IT WORKS:
   * Generates a unique key based on the 'type' and 'path', then stores the 'data' in an internal Map.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Isolation:** Ensures that account-level and vault-level secrets do not collide by using domain-prefixed keys.
   */
  public async storeSecret(type: KMSType, path: string, data: KMSSecretData): Promise<void> {
    const key = `${type}:${path}`;

    this.context.logger.debug({ type, path }, 'MOCK: Storing secret in Doppler');

    // HOW: Map-based persistence for instant retrieval during the same process lifecycle.
    this.secrets.set(key, data);
  }

  /**
   * getSecret
   *
   * Retrieves a previously stored secret from the mock memory.
   *
   * HOW IT WORKS:
   * Looks up the domain-prefixed key in the memory Map.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Data Integrity:** Throws a specific error if the path doesn't exist to prevent downstream logic from processing undefined credentials.
   */
  public async getSecret(type: KMSType, path: string): Promise<KMSSecretData> {
    const key = `${type}:${path}`;

    this.context.logger.debug({ type, path }, 'MOCK: Retrieving secret from Doppler');

    const secret = this.secrets.get(key);

    if (!secret) {
      // FAIL-SAFE: Prevents accidental usage of missing secrets.
      this.context.logger.error({ type, path }, 'MOCK: Doppler secret not found');
      throw new Error(`MOCK: Doppler secret not found at ${type}/${path}`);
    }

    return secret;
  }
}
