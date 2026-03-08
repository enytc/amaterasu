/**
 * Wallet Topics
 *
 * Defines the Kafka orchestration pipeline for the asynchronous multi-chain wallet creation workflow.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Saga Pattern:** Each topic represents a discrete step in the wallet lifecycle, allowing for granular retries and cross-chain consistency.
 */

/**
 * walletEntrypointTopic
 * WHY: Initial entrypoint for user-triggered wallet creation.
 */
export const walletEntrypointTopic = 'portfolio-wallets-entrypoint';

/**
 * walletsCreateAccountWalletTopic
 * WHY: Triggers the persistence of the base user account wallet record.
 */
export const walletsCreateAccountWalletTopic = 'portfolio-wallets-create-account-wallet';

/**
 * walletsCreateAccountBlockchainWalletTopic
 * WHY: Dispatches to the KMS worker for hardware-backed address generation.
 */
export const walletsCreateAccountBlockchainWalletTopic = 'portfolio-wallets-create-account-blockchain-wallet';

/**
 * walletsUpdateAccountWalletTopic
 * WHY: Finalizes the user wallet record with the generated blockchain metadata.
 */
export const walletsUpdateAccountWalletTopic = 'portfolio-wallets-update-account-wallet';

/**
 * walletsCreateVaultWalletTopic
 * WHY: Triggers the persistence of a locked investment vault wallet.
 */
export const walletsCreateVaultWalletTopic = 'portfolio-wallets-create-vault-wallet';

/**
 * walletsCreateVaultBlockchainWalletTopic
 * WHY: Dispatches to the KMS worker for vault-specific address generation.
 */
export const walletsCreateVaultBlockchainWalletTopic = 'portfolio-wallets-create-vault-blockchain-wallet';

/**
 * walletsUpdateVaultWalletTopic
 * WHY: Finalizes the vault wallet record with blockchain proof.
 */
export const walletsUpdateVaultWalletTopic = 'portfolio-wallets-update-vault-wallet';

/**
 * publishCreationEventTopic
 * WHY: System-wide notification event signifying the wallet stack is ready for use.
 */
export const publishCreationEventTopic = 'portfolio-wallets-publish-creation-event';
