// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Provides access to standard logging.
import { IKMSProvider, KMSSecretData, KMSType } from '@shared/adapters/kms/interface'; // KMS contracts and types. WHY: Defines the schema for our mock.
import { decode, encode } from '@shared/helpers/packer'; // Base64 encoding helpers. WHY: Used to simulate encryption/decryption in a zero-dependency way.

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
  private readonly context: Context; // Ref to global context. WHY: Mandatory for logging mock side-effects.
  // In-memory store organized by [TYPE] -> [USER_ID] -> [DATA]
  private readonly store: Map<string, Map<string, KMSSecretData>>; // HOW: Nested native Maps. WHY: Efficient O(1) lookups without persistence overhead.

  /**
   * constructor
   * WHY: Injects context to ensure mock operations are traceable and observable.
   */
  constructor(context: Context) {
    // HOW: Assign the core context to the local instance.
    this.context = context;
    // HOW: Initialize the primary storage Map.
    this.store = new Map();
  }

  /**
   * storeSecret
   *
   * Persists a sensitive payload to the in-memory mock store.
   *
   * HOW IT WORKS:
   * 1. Retrieves the secondary map for the given secret 'type'.
   * 2. Merges the new 'data' with any existing data for the 'userId' (simulating PATCH behavior).
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Realism:** Mocking the KV-v2 patch behavior ensures that code relying on incremental secret updates works as expected.
   */
  public async storeSecret(userId: string, type: KMSType, data: KMSSecretData): Promise<void> {
    // HOW: Log the storage intent to the debug stream.
    this.context.logger.debug({ userId, type }, '[KMSMock] Storing secret');

    // HOW: Lazily create the type-specific map if it doesn't exist.
    if (!this.store.has(type)) {
      this.store.set(type, new Map());
    }

    // HOW: Resolve the user-specific map.
    const typeMap = this.store.get(type)!;

    // HOW: Simulates HashiCorp Vault PATCH behavior by merging existing objects with new ones.
    const existing = typeMap.get(userId) || {};
    // WHY: Ensures that partial updates don't wipe out existing metadata (e.g. recovery keys).
    typeMap.set(userId, { ...existing, ...data });
  }

  /**
   * getSecret
   *
   * Retrieves a previously stored secret from the mock memory.
   *
   * HOW IT WORKS:
   * Looks up the 'userId' within the 'type' Map.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Failure Fidelity:** Throws an error structured like Vault's 404 response if the secret is missing, ensuring error-handling logic is tested.
   */
  public async getSecret(userId: string, type: KMSType): Promise<KMSSecretData> {
    // HOW: Audit the retrieval attempt.
    this.context.logger.debug({ userId, type }, '[KMSMock] Retrieving secret');

    // HOW: Traverse the nested map structure.
    const typeMap = this.store.get(type);
    const secret = typeMap?.get(userId);

    // HOW: Perform a null-check to simulate a missing secret.
    if (!secret) {
      // WHY: Simulating the exact error message format returned by HashiCorp Vault to test higher-level error handlers.
      this.context.logger.error({ userId, type }, '[KMSMock] Secret not found');
      throw new Error(`KMS API error 404: {"errors":["secret not found for user ${userId} in ${type}"]}`);
    }

    // WHY: Returns the data to the caller as if it came from a real API.
    return secret;
  }

  /**
   * encrypt
   *
   * Mock encryption that simply base64 encodes the JSON object.
   * WHY: Provides a functional, reversible way to test encryption logic without cryptographic overhead.
   */
  public async encrypt(data: Record<string, string>): Promise<string> {
    // HOW: Trace the operation.
    this.context.logger.debug('[KMSMock] Encrypting data');
    // HOW: Use 'packer.encode' to simulate ciphertext generation.
    return encode(data);
  }

  /**
   * decrypt
   *
   * Mock decryption that simply base64 decodes the ciphertext.
   * WHY: Complements 'encrypt' to ensure end-to-end data integrity in tests.
   */
  public async decrypt(ciphertext: string): Promise<Record<string, string>> {
    // HOW: Trace the operation.
    this.context.logger.debug('[KMSMock] Decrypting data');
    // HOW: Use 'packer.decode' to simulate plaintext recovery.
    return decode(ciphertext);
  }
}
