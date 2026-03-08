// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context.
import { IKMSProvider, KMSSecretData, KMSType } from '@shared/adapters/kms/interface'; // KMS contracts and types.

/**
 * KMSMockProvider
 *
 * High-fidelity in-memory implementation of the 'IKMSProvider' contract for local development.
 *
 * HOW IT WORKS:
 * Simulates a HashiCorp Vault KV-v2 engine by managing nested Maps of secret data in RAM.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Zero External Dependencies:** Ensures that the backend can be developed and tested without a live Vault instance.
 * 2. **State Isolation:** By using nested Maps, we prevent collisions between account-level and vault-level secrets.
 */
export class KMSMockProvider implements IKMSProvider {
  private readonly context: Context; // Ref to global context for tracing and logging.
  // In-memory store organized by [TYPE] -> [PATH] -> [DATA]
  private readonly store: Map<string, Map<string, KMSSecretData>>;

  /**
   * constructor
   * WHY: Injects context to ensure mock operations are traceable and observable.
   */
  constructor(context: Context) {
    this.context = context;
    this.store = new Map();
  }

  /**
   * storeSecret
   *
   * Persists a sensitive payload to the in-memory mock store.
   *
   * HOW IT WORKS:
   * 1. Retrieves the secondary map for the given secret 'type'.
   * 2. Merges the new 'data' with any existing data at the 'path' (simulating PATCH behavior).
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Realism:** Mocking the KV-v2 patch behavior ensures that code relying on incremental secret updates works as expected.
   */
  public async storeSecret(type: KMSType, path: string, data: KMSSecretData): Promise<void> {
    this.context.logger.debug({ type, path }, '[KMSMock] Storing secret');

    if (!this.store.has(type)) {
      this.store.set(type, new Map());
    }

    const typeMap = this.store.get(type)!;

    // HOW: Simulates HashiCorp Vault PATCH behavior by merging objects.
    const existing = typeMap.get(path) || {};
    typeMap.set(path, { ...existing, ...data });
  }

  /**
   * getSecret
   *
   * Retrieves a previously stored secret from the mock memory.
   *
   * HOW IT WORKS:
   * Looks up the 'path' within the 'type' Map.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Failure Fidelity:** Throws an error structured like Vault's 404 response if the secret is missing, ensuring error-handling logic is tested.
   */
  public async getSecret(type: KMSType, path: string): Promise<KMSSecretData> {
    this.context.logger.debug({ type, path }, '[KMSMock] Retrieving secret');

    const typeMap = this.store.get(type);
    const secret = typeMap?.get(path);

    if (!secret) {
      // WHY: Simulating the exact error message format returned by HashiCorp Vault.
      this.context.logger.error({ type, path }, '[KMSMock] Secret not found');
      throw new Error(`KMS API error 404: {"errors":["secret not found at ${type}/${path}"]}`);
    }

    return secret;
  }
}
