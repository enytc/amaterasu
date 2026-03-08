// Module imports
import { PrismaClient, WalletGroupType, WalletStatus, WalletType } from '@prisma/client'; // Data models and ORM client.

// Application imports
import type { Context } from '@framework/interfaces/context'; // Global dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base logic classes.
import { createKMSProvider } from '@shared/adapters/kms/factory';
import { IKMSProvider, KMSType } from '@shared/adapters/kms/interface';
import { createWalletProvider } from '@shared/adapters/wallet/factory';
import { CreatedWallet, IWalletProvider } from '@shared/adapters/wallet/interface'; // Unified wallet representation from provider.
import { generateHashedContext } from '@shared/helpers/hashed-context';

/**
 * VaultParams Type
 * Represents the investment parameters passed along the wallet creation chain.
 */
export type VaultParams = {
  period: number;
  strategy: string;
  startedAt: string;
  unlockAt: string;
};

/**
 * WalletImplementation Class
 *
 * HOW IT WORKS:
 * Encapsulates the domain logic for managing user wallets and investment vaults.
 * It coordinates between the internal database (Prisma), external blockchain
 * providers (Magic), and the secure Key Management System (Vault).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Data Consistency:** Manages a dual-state (Local DB + Provider) to ensure
 *    the app remains functional even if external providers are slow.
 * 2. **Security:** Abstracts KMS interactions to ensure sensitive entropy is only
 *    retrieved when explicitly needed for blockchain operations.
 */
export class WalletImplementation extends Implementation<Context> {
  private prisma: PrismaClient;
  private walletProvider: IWalletProvider;
  private kmsProvider: IKMSProvider;

  /**
   * Initializes the WalletImplementation.
   *
   * @param mode The execution mode (e.g., GraphQL).
   * @param context The application context.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    // Retrieve the Prisma client from the database dependency.
    this.prisma = this.context.database!.getClient();

    // Instantiate domain-specific providers directly.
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
   * Creates a local wallet record for a user.
   *
   * HOW IT WORKS:
   * Initializes a wallet record in the database with a 'PROCESSING' status.
   * This acts as a placeholder while the external blockchain creation is pending.
   *
   * @param userId The ID of the user.
   * @param type The type of wallet (ACCOUNT or VAULT).
   * @param name The descriptive name for the wallet.
   * @returns The created wallet record.
   */
  public async createLocalWallet(userId: string, type: WalletType) {
    // Create a new record with PROCESSING status.
    const wallet = await this.prisma.wallets.create({
      data: {
        userId,
        type,
        status: WalletStatus.PROCESSING,
      },
    });

    this.context.logger.info({ walletId: wallet.id }, 'Created new local wallet record');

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
   * @returns The created wallet details from the provider, strictly stripped of sensitive keys.
   */
  public async createBlockchainWallet(externalId: string, type: WalletGroupType, kmsType: KMSType): Promise<Omit<CreatedWallet, 'accessKey' | 'recoveryKey'>> {
    if (!this.walletProvider || !this.kmsProvider) {
      throw new Error('Required providers (Wallet or KMS) are not initialized in context');
    }

    const userId = this.context.currentUser?.id;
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

      this.context.logger.info({ externalId, network: wallet.network, address: wallet.publicAddress }, 'Blockchain wallet created successfully by provider');
    } catch (error) {
      const err = error as Error;
      // Security: Provider errors might leak the encryptionContext or other metadata.
      this.context.logger.debug({ error: err, externalId }, 'Blockchain wallet creation provider details');
      this.context.logger.error({ message: err.message, externalId }, 'Provider failed to create blockchain wallet');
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

    while (!kmsSuccess && kmsAttempts < maxKmsAttempts) {
      kmsAttempts++;
      try {
        await this.kmsProvider.storeSecret(kmsType, userId, secretData);
        kmsSuccess = true;
        this.context.logger.info({ externalId, kmsType, attempt: kmsAttempts }, 'Wallet secrets securely anchored in KMS');
      } catch (error) {
        const err = error as Error;
        // Security: KMS errors should be handled with care regarding error object leakage.
        this.context.logger.debug({ error: err, externalId, attempt: kmsAttempts }, 'KMS storage failure technical details');
        this.context.logger.warn({ message: err.message, externalId, attempt: kmsAttempts }, 'Transient failure storing secrets in KMS');
        if (kmsAttempts < maxKmsAttempts) {
          // Exponential backoff: 500ms, 1000ms
          await new Promise((resolve) => setTimeout(resolve, 500 * kmsAttempts));
        }
      }
    }

    if (!kmsSuccess) {
      // CRITICAL FAILURE: We generated a wallet but failed to store the keys after retries.
      // This requires immediate operational intervention. The keys will be lost when the process exits.
      this.context.logger.fatal(
        { externalId, userId, kmsType },
        'CRITICAL SECURITY EVENT: Wallet created on blockchain, but keys could not be persisted to KMS after retries. Keys are currently orphaned in memory and will be lost!',
      );
      throw new Error(`CRITICAL: Failed to persist wallet secrets to KMS. Manual intervention required for externalId: ${externalId}`);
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
   * Updates a local wallet record with blockchain details and sets its status to ACTIVE.
   *
   * HOW IT WORKS:
   * Once the provider confirms creation, we update our local record with the
   * public address and network details, then promote the status to 'ACTIVE'.
   *
   * @param id The internal wallet ID.
   * @param providerId The unique ID assigned by the blockchain provider.
   * @param address The public blockchain address.
   * @param network The network name.
   * @returns The updated wallet record.
   */
  public async updateLocalWallet(id: string, providerId: string, address: string, network: string) {
    this.context.logger.info({ id, providerId }, 'Updating local wallet with blockchain details...');

    const wallet = await this.prisma.wallets.update({
      where: { id },
      data: {
        externalId: providerId,
        address,
        network,
        status: WalletStatus.ACTIVE,
      },
    });

    return wallet;
  }
}
