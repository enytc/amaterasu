/**
 * KMSType
 * WHY: Categorizes cryptographic secrets into distinct logical domains (Accounts vs Vaults) to enforce access control boundaries.
 */
export enum KMSType {
  ACCOUNT = 'accounts', // WHY: Used for secrets related to user accounts (e.g., master keys).
  VAULT = 'vaults', // WHY: Used for secrets related to specific investment vaults (e.g., strategy-specific keys).
}

/**
 * KMSSecretData
 * WHY: Strict DTO structure to ensure cryptographic metadata (keys, contexts) is consistently handled across all providers.
 */
export interface KMSSecretData {
  encryptionContext?: string; // HOW: Passed as Aad for envelope encryption. WHY: Provides verifiable context for the secret.
  accessKey?: string; // HOW: The raw or wrapped key material. WHY: Core secret payload required for wallet operations.
  recoveryKey?: string; // HOW: Backup key material. WHY: Ensures data recovery if the primary access key is lost.
}

/**
 * IKMSProvider
 *
 * Abstract contract for the Key Management System (KMS) integration.
 *
 * HOW IT WORKS:
 * Provides a unified interface for storing and retrieving sensitive binary data or keys.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Infrastructure Independence:** Allows the application to switch between Infisical, AWS KMS, or HashiCorp Vault without changing core business logic.
 * 2. **Security Portability:** Simplifies local development by allowing a 'Mock' provider while maintaining production security on real hardware.
 */
export interface IKMSProvider {
  /**
   * storeSecret
   * HOW: Atomically persists a secret payload to the configured KMS.
   * WHY: Requires 'userId' and 'type' to identify the secret storage location internally.
   */
  storeSecret(userId: string, type: KMSType, data: KMSSecretData): Promise<void>;

  /**
   * getSecret
   * HOW: Retrieves and decodes a secret payload from the KMS.
   */
  getSecret(userId: string, type: KMSType): Promise<KMSSecretData>;

  /**
   * encrypt
   * HOW: Encrypts a JSON object into a ciphertext string using the KMS.
   */
  encrypt(data: Record<string, string>): Promise<string>;

  /**
   * decrypt
   * HOW: Decrypts a ciphertext string back into a JSON object using the KMS.
   */
  decrypt(ciphertext: string): Promise<Record<string, string>>;
}
