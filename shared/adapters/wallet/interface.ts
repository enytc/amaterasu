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
  id: string; // HOW: Provider-specific GUID. WHY: Unique handle for the logical wallet collection.
  metadata: {
    resourceId: string; // HOW: Local system ID. WHY: Links the external group to our internal domain models.
  };
};

/**
 * Common configuration for creating a wallet.
 * Maps to generic concepts that most providers support.
 */
export type CreateWalletOptions = {
  resourceId: string; // HOW: UUID or identifier. WHY: Tracks the wallet back to a specific user or asset.
  walletGroupId: string; // HOW: Parent GUID. WHY: Ensures correct ownership hierarchy in custodial systems.
  encryptionContext: string; // HOW: Hashed passcode or context string. WHY: Required for TEE-backed key derivation.
};

/**
 * Unified representation of a created wallet.
 */
export type CreatedWallet = {
  id: string; // HOW: External GUID. WHY: Permanent reference for the wallet in the provider API.
  publicAddress: string; // HOW: 0x-prefixed hex. WHY: The on-chain address for receiving and tracking funds.
  network: string; // HOW: Chain identifier (e.g. 'ethereum-sepolia'). WHY: Ensures transactions are routed to the correct blockchain.
  walletGroupId?: string; // HOW: Parent ID. WHY: Optional reference to the containing wallet group.
  accessKey?: string; // HOW: Encrypted string. WHY: Temporary access key for cryptographic operations.
  recoveryKey?: string; // HOW: Encrypted string. WHY: Emergency key for restoring access to the wallet.
  metadata?: {
    resourceId: string; // HOW: Domain identifier. WHY: Cross-referencing ID for audit and logging.
  };
};
