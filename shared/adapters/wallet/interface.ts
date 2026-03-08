/**
 * IWalletProvider
 *
 * Abstract contract for custodial wallet orchestration and key-pair management.
 *
 * WHY:
 * 1. **Infrastructure Agnostic:** Decouples business logic from specific wallet-as-a-service (WaaS) providers (e.g., Magic Labs).
 * 2. **Security Abstraction:** Provides a unified interface for TEE-backed encryption without exposing vendor-specific complexities.
 */
export interface IWalletProvider {
  /**
   * createWalletGroup
   * HOW: Initializes a logical grouping of wallets (e.g., for a specific user or vault strategy).
   */
  createWalletGroup(resourceId: string): Promise<CreatedWalletGroup>;

  /**
   * createWallet
   * HOW: Generates a new custodial wallet on a specified network with provider-specific encryption.
   */
  createWallet(options: CreateWalletOptions): Promise<CreatedWallet>;

  /**
   * getWalletGroupId
   * HOW: Resolves the provider's internal UUID for a given local resource identifier.
   */
  getWalletGroupId(resourceId: string): Promise<string | null>;
}

/**
 * Unified representation of a created wallet group.
 */
export type CreatedWalletGroup = {
  /**
   * The unique identifier assigned by the provider.
   */
  id: string;

  /**
   * Metadata associated with the wallet group.
   */
  metadata: {
    resourceId: string;
  };
};

/**
 * Common configuration for creating a wallet.
 * Maps to generic concepts that most providers support.
 */
export type CreateWalletOptions = {
  /**
   * The customer-provided resource ID for the wallet.
   */
  resourceId: string;

  /**
   * The ID of the wallet group this wallet will belong to.
   */
  walletGroupId: string;

  /**
   * The hashed passcode or context for TEE encryption.
   */
  encryptionContext: string;
};

/**
 * Unified representation of a created wallet.
 */
export type CreatedWallet = {
  /**
   * The unique identifier assigned by the provider.
   */
  id: string;

  /**
   * The public blockchain address of the wallet.
   */
  publicAddress: string;

  /**
   * The network the wallet was created on.
   */
  network: string;

  /**
   * The wallet group ID this wallet belongs to.
   */
  walletGroupId?: string;

  /**
   * The access key for the wallet.
   */
  accessKey?: string;

  /**
   * The recovery key for the wallet.
   */
  recoveryKey?: string;

  /**
   * Metadata associated with the wallet.
   */
  metadata?: {
    resourceId: string;
  };
};
