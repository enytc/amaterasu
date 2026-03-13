// Module imports
import { InfisicalSDK, SecretType } from '@infisical/sdk'; // Official Node.js SDK for Infisical. WHY: Standard interface for interacting with the secret store.

// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Essential for logging and dynamic config access.
import { IKMSProvider, KMSSecretData, KMSType } from '@shared/adapters/kms/interface'; // KMS contracts and types. WHY: Defines the provider contract.
import { decode, encode } from '@shared/helpers/packer'; // Base64 encoding helpers. WHY: Used to serialize complex objects into secret strings.
import { infisicalConfig } from './configuration'; // Lazy-loaded Infisical configuration. WHY: Accesses validated credentials for auth.

/**
 * InfisicalProvider
 *
 * Concrete implementation of the 'IKMSProvider' contract using Infisical.
 *
 * HOW IT WORKS:
 * Connects to Infisical using Universal Auth (Machine Identity) to store and retrieve sensitive payload.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Secret Security:** Infisical is our chosen secret management platform for KMS operations.
 * 2. **Environment Isolation:** Uses environment dynamically based on the system config to maintain boundaries.
 */
export class InfisicalProvider implements IKMSProvider {
  private readonly context: Context; // Ref to the global context. WHY: Mandatory for traceable operations.
  private readonly client: InfisicalSDK; // The initialized SDK client. WHY: Maintains connection state to the vendor.
  private isAuthenticated = false; // Flag to track auth status. WHY: Prevents redundant login calls.

  /**
   * constructor
   * WHY: Injects context to ensure all KMS operations are traceable and observable.
   */
  constructor(context: Context) {
    // HOW: Assign the application context to the local instance.
    this.context = context;
    // HOW: Initialize the SDK without auth; login happens lazily on first request.
    this.client = new InfisicalSDK();
  }

  /**
   * authenticate
   *
   * Authenticates the Infisical client using Universal Auth if not already authenticated.
   *
   * HOW IT WORKS:
   * Uses Machine Identity Client ID and Secret to fetch an access token.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Lazy Authentication:** Defers authentication until the first secret operation is requested to optimize startup.
   */
  private async authenticate(): Promise<void> {
    // HOW: Check the internal state flag to avoid unnecessary network Round-trips.
    if (this.isAuthenticated) {
      return; // Already authenticated.
    }

    // HOW: Log the authentication attempt for audit trails.
    this.context.logger.debug('KMS: Authenticating Infisical client via Universal Auth');

    // HOW: Execute the login flow with the configured machine identity credentials.
    await this.client.auth().universalAuth.login({
      clientId: infisicalConfig.clientId, // WHY: Authenticates our identity.
      clientSecret: infisicalConfig.clientSecret, // WHY: Proves our identity.
    });

    // HOW: Update the internal flag on success.
    this.isAuthenticated = true;
    // HOW: Log the successful initialization.
    this.context.logger.info('KMS: Successfully authenticated Infisical client');
  }

  /**
   * getVaultPath
   *
   * Maps internal KMSType to the appropriate Infisical secret path.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Scope Isolation:** Enforces strict logical boundaries between account keys and vault keys.
   */
  private getVaultPath(type: KMSType): string {
    // HOW: Ternary logic to resolve the path string. WHY: Prevents magic strings in the logic.
    return type === KMSType.ACCOUNT ? '/account-wallets' : '/vault-wallets';
  }

  /**
   * storeSecret
   *
   * Persists a sensitive secret payload to Infisical.
   *
   * HOW IT WORKS:
   * Encodes the data using the packer helper and pushes it to the respective path and environment.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Security:** Ensures sensitive KMS data is stored safely in Infisical and can be accessed dynamically.
   */
  public async storeSecret(userId: string, type: KMSType, data: KMSSecretData): Promise<void> {
    // HOW: Ensure the client is logged in before performing operations.
    await this.authenticate();

    // HOW: Resolve the path and environment name from the configuration.
    const vaultPath = this.getVaultPath(type);
    const environment = this.context.config.core.environment.name; // WHY: Ensures secrets stay within their env (e.g., 'dev').

    // HOW: Log the storage intent with metadata.
    this.context.logger.debug({ userId, type, vaultPath, environment }, 'KMS: Storing secret in Infisical');

    // HOW: Sanitize the object to ensure only relevant fields are encoded.
    const record: Record<string, string> = {};
    if (data.encryptionContext) record.encryptionContext = data.encryptionContext; // WHY: Optional Aad context.
    if (data.accessKey) record.accessKey = data.accessKey; // WHY: Primary secret material.
    if (data.recoveryKey) record.recoveryKey = data.recoveryKey; // WHY: Backup secret material.

    // HOW: Serialize the record into a base64 string for storage.
    const encodedSecretValue = encode(record);

    // HOW: Call the Infisical API to upsert the secret by name (userId).
    await this.client.secrets().createSecret(userId, {
      environment: environment, // WHY: Scopes the secret to the current runtime environment.
      projectId: infisicalConfig.projectId, // WHY: Specifies the container project.
      secretValue: encodedSecretValue, // WHY: The actual encrypted/encoded payload.
      secretPath: vaultPath, // WHY: Logical folder in the secret store.
      skipMultilineEncoding: true, // WHY: Base64 data doesn't need additional multiline processing.
      type: SecretType.Personal, // WHY: Prevents accidental sharing of individual user secrets.
    });

    // HOW: Log completion.
    this.context.logger.info({ userId, type }, 'KMS: Successfully stored secret in Infisical');
  }

  /**
   * getSecret
   *
   * Retrieves a previously stored secret from Infisical.
   *
   * HOW IT WORKS:
   * Fetches the encoded string by name and path, then decodes it back to KMSSecretData.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Data Integrity:** Reconstructs the exact object structure originally stored.
   */
  public async getSecret(userId: string, type: KMSType): Promise<KMSSecretData> {
    // HOW: Lazy authentication check.
    await this.authenticate();

    // HOW: Identify the location.
    const vaultPath = this.getVaultPath(type);
    const environment = this.context.config.core.environment.name;

    // HOW: Audit the retrieval attempt.
    this.context.logger.debug({ userId, type, vaultPath, environment }, 'KMS: Retrieving secret from Infisical');

    try {
      // HOW: Pull the latest secret value from the vendor.
      const singleSecret = await this.client.secrets().getSecret({
        environment: environment,
        projectId: infisicalConfig.projectId,
        secretName: userId, // WHY: The userId is used as the secret's unique key.
        secretPath: vaultPath,
        viewSecretValue: true, // WHY: We need the actual plaintext value for our use.
        type: SecretType.Personal, // WHY: Identity consistency check.
      });

      // HOW: Deserialize the base64 string back into a JSON object.
      const decoded = decode(singleSecret.secretValue);

      // HOW: Log success.
      this.context.logger.info({ userId, type }, 'KMS: Successfully retrieved secret from Infisical');

      // HOW: Map the decoded record back to our structured DTO.
      return {
        encryptionContext: decoded.encryptionContext,
        accessKey: decoded.accessKey,
        recoveryKey: decoded.recoveryKey,
      };
    } catch (error) {
      // WHY: Detailed logging for troubleshooting while throwing a clean domain error.
      this.context.logger.error({ userId, type, error }, 'KMS: Infisical secret not found or access denied');
      // WHY: Stop domain execution if the required secret cannot be retrieved.
      throw new Error(`KMS: Infisical secret not found for ${userId}/${type}`);
    }
  }

  /**
   * encrypt
   *
   * Encrypts a JSON object into a ciphertext string using Infisical KMS.
   *
   * HOW IT WORKS:
   * 1. Encodes the JSON object into a base64 string using 'packer.encode'.
   * 2. Calls Infisical's KMS encryption API with the encoded plaintext and the configured keyId.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Unified Encryption:** Leverages Infisical's underlying HSM/KMS for hardware-backed security while maintaining a simple object-based API.
   */
  public async encrypt(data: Record<string, string>): Promise<string> {
    // HOW: Lazy authentication check.
    await this.authenticate();

    // HOW: Audit the encryption flow.
    this.context.logger.debug('KMS: Encrypting data in Infisical');

    // HOW: Pack the object into a single string for transmission to the HSM.
    const encodedData = encode(data);

    // HOW: Call the hardware-backed encryption API.
    const result = await this.client.kms().encryption().encrypt({
      keyId: infisicalConfig.kmsKeyId, // WHY: The master key used for wrapping.
      plaintext: encodedData, // WHY: The payload to protect.
    });

    // HOW: Audit completion.
    this.context.logger.info('KMS: Successfully encrypted data');

    // WHY: Returns the encrypted ciphertext string.
    return result;
  }

  /**
   * decrypt
   *
   * Decrypts a ciphertext string back into a JSON object using Infisical KMS.
   *
   * HOW IT WORKS:
   * 1. Calls Infisical's KMS decryption API with the ciphertext and the configured keyId.
   * 2. Decodes the resulting plaintext back into a JSON object using 'packer.decode'.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Inverse Integrity:** Directly reverses the 'encrypt' process using the same cryptographic anchors.
   */
  public async decrypt(ciphertext: string): Promise<Record<string, string>> {
    // HOW: Lazy authentication check.
    await this.authenticate();

    // HOW: Audit the decryption flow.
    this.context.logger.debug('KMS: Decrypting data in Infisical');

    // HOW: Call the hardware-backed decryption API.
    const result = await this.client.kms().encryption().decrypt({
      keyId: infisicalConfig.kmsKeyId, // WHY: Must match the key used for encryption.
      ciphertext, // WHY: The protected payload to unlock.
    });

    // HOW: Unpack the decrypted base64 string back into the original structured object.
    const decoded = decode(result);

    // HOW: Audit completion.
    this.context.logger.info('KMS: Successfully decrypted data');

    // WHY: Returns the original record to the caller.
    return decoded;
  }
}
