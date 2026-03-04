/**
 * KMSType Enum
 *
 * Defines the available scopes for KMS operations.
 */
export enum KMSType {
  ACCOUNT = 'accounts',
  VAULT = 'vaults',
}

/**
 * KMSSecretData Interface
 *
 * Defines the strict structure of the data stored in the KMS for a given wallet.
 */
export interface KMSSecretData {
  encryptionContext?: string;
  accessKey?: string;
  recoveryKey?: string;
}

/**
 * IKMSProvider Interface
 *
 * Defines the common contract for Key Management System operations across different infrastructure providers.
 * This allows the business logic to remain agnostic of the underlying KMS (e.g., Vault, AWS KMS, etc.).
 */
export interface IKMSProvider {
  /**
   * Stores a sensitive secret in the KMS.
   *
   * @param type The scope of the secret (accounts or vaults).
   * @param path The unique identifier/path for the secret.
   * @param data The strictly typed secret data to be stored.
   * @returns A promise resolving when the operation is complete.
   */
  storeSecret(type: KMSType, path: string, data: KMSSecretData): Promise<void>;

  /**
   * Retrieves a secret from the KMS.
   *
   * @param type The scope of the secret (accounts or vaults).
   * @param path The unique identifier/path for the secret.
   * @returns A promise resolving to the strictly typed secret data.
   */
  getSecret(type: KMSType, path: string): Promise<KMSSecretData>;
}
