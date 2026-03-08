/**
 * KMSType
 * WHY: Categorizes cryptographic secrets into distinct logical domains (Accounts vs Vaults) to enforce access control boundaries.
 */
export enum KMSType {
  ACCOUNT = 'accounts',
  VAULT = 'vaults',
}

/**
 * KMSSecretData
 * WHY: Strict DTO structure to ensure cryptographic metadata (keys, contexts) is consistently handled across all providers.
 */
export interface KMSSecretData {
  encryptionContext?: string; // Optional context for envelope encryption (Aad).
  accessKey?: string; // The primary encrypted/protected key.
  recoveryKey?: string; // Secondary key for disaster recovery scenarios.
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
 * 1. **Infrastructure Independence:** Allows the application to switch between Doppler, AWS KMS, or HashiCorp Vault without changing core business logic.
 * 2. **Security Portability:** Simplifies local development by allowing a 'Mock' provider while maintaining production security on real hardware.
 */
export interface IKMSProvider {
  /**
   * storeSecret
   * HOW: Atomically persists a secret payload to the configured KMS path.
   */
  storeSecret(type: KMSType, path: string, data: KMSSecretData): Promise<void>;

  /**
   * getSecret
   * HOW: Retrieves and decodes a secret payload from the KMS.
   */
  getSecret(type: KMSType, path: string): Promise<KMSSecretData>;
}
