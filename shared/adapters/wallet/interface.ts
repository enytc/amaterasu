/**
 * IWalletProvider Interface
 *
 * Defines the common contract for wallet management across different infrastructure providers (e.g., wallet-mock, Magic Labs).
 * This abstraction allows the business logic to remain agnostic of the underlying KMS or custodial service.
 */
export interface IWalletProvider {
  /**
   * Creates a new Wallet Group in the provider.
   *
   * @param resourceId The customer-provided resource ID for the wallet group.
   * @returns A promise resolving to the created wallet group details.
   */
  createWalletGroup(resourceId: string): Promise<CreatedWalletGroup>;

  /**
   * Creates a new custodial wallet on a specific blockchain network.
   *
   * @param options Configuration for the new wallet.
   * @returns A promise resolving to the created wallet details.
   */
  createWallet(options: CreateWalletOptions): Promise<CreatedWallet>;

  /**
   * Retrieves the wallet group ID for a specific resource ID from the provider.
   *
   * @param resourceId The customer-provided resource ID to search for.
   * @returns A promise resolving to the wallet group UUID if found, otherwise null.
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
