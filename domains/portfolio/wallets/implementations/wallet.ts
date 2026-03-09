// Module imports
import { PrismaClient, WalletGroupType, WalletStatus, WalletType } from '@prisma/client'; // WHY: Database types for strict wallet state transitions and categorization.

// Application imports
import type { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base logic and mode classification.
import { createKMSProvider } from '@shared/adapters/kms/factory'; // WHY: Factory to instantiate secure key management adapters.
import { IKMSProvider, KMSType } from '@shared/adapters/kms/interface'; // WHY: Contract for hardware-backed secret storage.
import { createWalletProvider } from '@shared/adapters/wallet/factory'; // WHY: Factory for blockchain-agnostic wallet operations.
import { CreatedWallet, IWalletProvider } from '@shared/adapters/wallet/interface'; // Unified wallet representation from provider.
import { generateHashedContext } from '@shared/helpers/hashed-context'; // WHY: Helper to create deterministic, salted entropy for key derivation.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Security utility to prevent logging unencrypted sensitive information.

/**
 * VaultParams
 * WHY: Captures the investment lifecycle parameters required during the wallet creation saga.
 */
export type VaultParams = {
  period: number; // WHY: Duration of the lock-up period in years.
  strategy: string; // WHY: User-selected risk profile (STABILITY/WEALTH).
  startedAt: string;
  unlockAt: string; // WHY: Calculated maturity date for asset release.
};

/**
 * WalletImplementation
 *
 * The brain of the portfolios domain, managing the lifecycle of both standard and investment wallets.
 *
 * HOW IT WORKS:
 * 1. Orchestrates the dual-state between the local database and external blockchain providers (Magic, KMS).
 * 2. Implements a saga-like workflow to ensure atomic initialization across providers.
 * 3. Enforces a strict cryptographic boundary by anchoring entropy in KMS immediately after creation.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Resilience:** If an external provider (Magic) or the KMS fails, the system uses status flags (PROCESSING/FAILED) to allow for manual or automated recovery without losing chain state.
 * **Security:** Deterministic encryption context ensures that even if a database snapshot is leaked, wallet secrets cannot be derived without the HSM/KMS keys.
 */
export class WalletImplementation extends Implementation<Context> {
  private prisma: PrismaClient;
  private walletProvider: IWalletProvider;
  private kmsProvider: IKMSProvider;

  /**
   * constructor
   * HOW: Initializes shared providers and persistence clients using the provided application context.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();

    // 1. Dependency Initialization.
    // WHY: In-memory factory calls are preferred over direct instantiation to allow for environment-based provider swapping (e.g., Mock vs. Magic).
    this.walletProvider = createWalletProvider(this.context);
    this.kmsProvider = createKMSProvider(this.context);
  }

  /**
   * Creates a new Wallet Group in both the provider and the local database.
   *
   * HOW IT WORKS:
   * 1. Checks if a wallet group already exists for the given type in the provider.
   * 2. If it does not exist, requests the provider to create a new wallet group.
   * 3. Persists the provider's assigned ID and the group type into our local database.
   * 4. Returns the UUID of the newly created local record.
   *
   * @param type The business logic type for the group (e.g., ACCOUNT or VAULT).
   * @returns The local database ID of the created wallet group, or null if it already exists.
   */
  public async createWalletGroup(type: WalletGroupType): Promise<string | null> {
    // Ensure the wallet provider is initialized before proceeding.
    if (!this.walletProvider) {
      throw new Error('Wallet provider is not initialized in context');
    }

    this.context.logger.info({ type }, 'Synchronizing wallet group ID between provider and database...');

    // 1. Check if the wallet group already exists in the provider.
    // WHY: We need to avoid duplicate group creation in external providers like Magic.
    const existingWalletGroupId = await this.walletProvider.getWalletGroupId(type);

    let targetWalletGroupId: string;

    if (existingWalletGroupId) {
      // If it exists, we reuse the existing ID instead of creating a new one.
      this.context.logger.warn({ type, existingWalletGroupId }, 'Wallet group already exists in provider, skipping provider creation.');
      targetWalletGroupId = existingWalletGroupId;
    } else {
      // 2. Request the creation of a new wallet group in the provider if it doesn't exist.
      this.context.logger.info({ type }, 'Creating new wallet group in provider...');
      const result = await this.walletProvider.createWalletGroup(type);
      targetWalletGroupId = result.id;
      this.context.logger.info({ type, walletGroupId: targetWalletGroupId }, 'Wallet group created in provider');
    }

    // 3. Before creating the local record, check if it already exists in the database.
    // WHY: Prevents unique constraint violations and ensures local idempotency.
    const existingWalletGroup = await this.prisma.walletGroups.findFirst({
      where: {
        walletGroupId: targetWalletGroupId,
        type,
      },
    });

    if (existingWalletGroup) {
      this.context.logger.info({ id: existingWalletGroup.id, type }, 'Wallet group record already exists in local database');
      return existingWalletGroup.id;
    }

    this.context.logger.info({ type, walletGroupId: targetWalletGroupId }, 'Persisting wallet group record to local database...');

    // 4. Persist the wallet group record in the local database.
    const walletGroup = await this.prisma.walletGroups.create({
      data: {
        walletGroupId: targetWalletGroupId,
        type,
      },
    });

    this.context.logger.info({ id: walletGroup.id, type }, 'Wallet group record successfully persisted');

    // 5. Return the ID of the local record (new or existing).
    return walletGroup.id;
  }

  /**
   * createLocalWallet
   *
   * Initializes a "placeholder" wallet record in our ecosystem.
   *
   * HOW IT WORKS:
   * Inserts a record into the 'wallets' table with status 'PROCESSING'.
   *
   * WHY: This ensures that even if the blockchain provider is slow or fails, the user can see that their request is being handled (improves UX perception).
   */
  public async createLocalWallet(userId: string, type: WalletType) {
    const wallet = await this.prisma.wallets.create({
      data: {
        userId,
        type,
        status: WalletStatus.PROCESSING, // WHY: Locks the record for the multi-chain saga to prevent duplicate creations.
      },
    });

    this.context.logger.info({ walletId: wallet.id }, 'Created placeholder local wallet record');

    return wallet;
  }

  /**
   * Creates a wallet through the configured blockchain provider.
   *
   * HOW IT WORKS:
   * 1. Validates dependencies and retrieves the correct wallet group ID.
   * 2. Generates a deterministic encryption context to prevent replay/collision attacks.
   * 3. Calls the wallet provider (e.g., Magic) to generate the actual blockchain account.
   * 4. Securely stores the sensitive keys in KMS using a retry mechanism for resilience.
   * 5. Strips sensitive keys from the return payload to prevent accidental exposure.
   *
   * @param externalId The internal record ID to correlate with the provider (used as resourceId).
   * @param type The wallet group type used for business logic tagging.
   * @param kmsType The KMS scope (ACCOUNT or VAULT) used to fetch secrets.
   * @param requestUserId Explicitly provided user ID (required for gRPC/Consumer flows where context.currentUser is synthetic).
   * @returns The created wallet details from the provider, strictly stripped of sensitive keys.
   */
  public async createBlockchainWallet(externalId: string, type: WalletGroupType, kmsType: KMSType, requestUserId?: string): Promise<Omit<CreatedWallet, 'accessKey' | 'recoveryKey'>> {
    if (!this.walletProvider || !this.kmsProvider) {
      throw new Error('Required providers (Wallet or KMS) are not initialized in context');
    }

    const userId = requestUserId || this.context.currentUser?.id;
    if (!userId) {
      throw new Error('User not authenticated for wallet creation');
    }

    this.context.logger.info({ externalId, type, kmsType, userId }, 'Initiating secure blockchain wallet creation pipeline...');

    // 1. Retrieve the wallet group ID
    const walletGroup = await this.prisma.walletGroups.findFirst({
      where: { type },
    });

    if (!walletGroup) {
      throw new Error(`Wallet group not found in database for type ${type}`);
    }

    // 2. Generate the deterministic encryption context
    const encryptionContext = generateHashedContext(userId, externalId);

    // 3. Request the blockchain account creation
    let wallet: CreatedWallet;
    try {
      wallet = await this.walletProvider.createWallet({
        resourceId: externalId,
        walletGroupId: walletGroup.walletGroupId,
        encryptionContext,
      });

      // VALIDATION GUARD: Ensure the provider actually returned valid structural data.
      if (!wallet || !wallet.id || !wallet.publicAddress || !wallet.network) {
        throw new Error('Wallet provider returned incomplete or malformed wallet structural data');
      }

      this.context.logger.info({ externalId, network: wallet.network, address: wallet.publicAddress }, 'Blockchain wallet created successfully by provider');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      // Security: Provider errors might leak the encryptionContext or other metadata via underlying HTTP Request configs (like Axios/Fetch internals).
      // We pass the error through maskData to ensure any deep nested 'encryption_context' string is redacted before it hits Sentry/CloudWatch.
      this.context.logger.debug({ error: maskData(error), externalId }, 'Blockchain wallet creation provider details');
      this.context.logger.error({ message: errorMessage, externalId }, 'Provider failed to create blockchain wallet');
      throw error; // Fail fast: propagate the exact provider error so the consumer can handle/retry it.
    }

    // 4. The Cryptographic Boundary: Store secrets in KMS with high resilience.
    // If the provider succeeds but KMS fails, we risk holding "orphaned" keys in RAM.
    const secretData: Record<string, string> = { encryptionContext };
    if (wallet.accessKey) secretData.accessKey = wallet.accessKey;
    if (wallet.recoveryKey) secretData.recoveryKey = wallet.recoveryKey;

    let kmsSuccess = false;
    let kmsAttempts = 0;
    const maxKmsAttempts = 3;

    // WHY: A user can own multiple Vault wallets. Using strictly the `userId` as the KMS path would overwrite
    // the previous vault's keys, permanently destroying access to the old wallet's assets.
    // We bind the KMS path cryptographically to both the user and the specific wallet instance.
    const kmsPath = `${userId}/${externalId}`;

    try {
      while (!kmsSuccess && kmsAttempts < maxKmsAttempts) {
        kmsAttempts++;
        try {
          await this.kmsProvider.storeSecret(kmsType, kmsPath, secretData);
          kmsSuccess = true;
          this.context.logger.info({ externalId, kmsType, attempt: kmsAttempts }, 'Wallet secrets securely anchored in KMS');
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          // Security: KMS errors should be handled with care regarding error object leakage.
          this.context.logger.debug({ error: maskData(error), externalId, attempt: kmsAttempts }, 'KMS storage failure technical details');
          this.context.logger.warn({ message: errorMessage, externalId, attempt: kmsAttempts }, 'Transient failure storing secrets in KMS');

          if (kmsAttempts < maxKmsAttempts) {
            // Exponential backoff: 500ms, 1000ms with jitter
            const jitter = Math.random() * 200;
            await new Promise((resolve) => setTimeout(resolve, 500 * kmsAttempts + jitter));
          }
        }
      }

      if (!kmsSuccess) {
        // CRITICAL FAILURE: We generated a wallet but failed to store the keys after retries.
        // This requires immediate operational intervention. The keys will be lost when the process exits.
        this.context.logger.fatal(
          { externalId, userId, kmsType, kmsPath },
          'CRITICAL SECURITY EVENT: Wallet created on blockchain, but keys could not be persisted to KMS after retries. Keys are currently orphaned in memory and will be lost!',
        );
        throw new Error(`CRITICAL: Failed to persist wallet secrets to KMS. Manual intervention required for externalId: ${externalId}`);
      }
    } finally {
      // SECURITY: Aggressively obliterate sensitive key material from memory references immediately after the KMS storage sequence concludes (whether by success or catastrophic failure).
      // WHY: In V8 JavaScript, simply setting a string to '' creates a new empty string, leaving the old key in the heap until Garbage Collection.
      // Using the 'delete' operator completely breaks the hidden class reference, ensuring the object immediately releases the memory pointer, drastically reducing the exposure window against memory-dump attacks.
      delete wallet.accessKey;
      delete wallet.recoveryKey;
      delete secretData.accessKey;
      delete secretData.recoveryKey;
      delete secretData.encryptionContext;
    }

    // 5. Strip sensitive data before returning to the rest of the application.
    // This strictly enforces that keys do not accidentally leak into logs, Kafka messages, or DBs.
    return {
      id: wallet.id,
      publicAddress: wallet.publicAddress,
      network: wallet.network,
    };
  }

  /**
   * updateLocalWallet
   *
   * Finalizes a wallet record with provider-confirmed metadata.
   *
   * HOW IT WORKS:
   * Updates the 'externalId' (Magic ID), 'address' (Blockchain), and 'network' details.
   * Promotes the status to 'ACTIVE'.
   *
   * WHY: Signals the end of the technical creation flow and enables financial operations for this wallet.
   */
  public async updateLocalWallet(id: string, providerId: string, address: string, network: string) {
    this.context.logger.info({ id, providerId }, 'Finalizing local wallet status to ACTIVE...');

    const wallet = await this.prisma.wallets.update({
      where: { id },
      data: {
        externalId: providerId,
        address,
        network,
        status: WalletStatus.ACTIVE, // HOW: Enables the wallet for trading/transfers.
      },
    });

    return wallet;
  }
}
