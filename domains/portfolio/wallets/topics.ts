/**
 * Defines the Kafka topics for the Wallets domain.
 * These topics are used for asynchronous wallet operations.
 */

/**
 * Entrypoint topic for wallet creation requests.
 * Messages sent here trigger the wallet creation workflow.
 */
export const walletEntrypointTopic = 'portfolio-wallets-entrypoint';

/**
 * Topic for creating a local account wallet record.
 */
export const walletsCreateAccountWalletTopic = 'portfolio-wallets-create-account-wallet';

/**
 * Topic for creating an account wallet on the blockchain (KMS provider).
 */
export const walletsCreateAccountBlockchainWalletTopic = 'portfolio-wallets-create-account-blockchain-wallet';

/**
 * Topic for updating account wallet metadata.
 */
export const walletsUpdateAccountWalletTopic = 'portfolio-wallets-update-account-wallet';

/**
 * Topic for creating a local vault wallet record.
 */
export const walletsCreateVaultWalletTopic = 'portfolio-wallets-create-vault-wallet';

/**
 * Topic for creating a vault wallet on the blockchain (KMS provider).
 */
export const walletsCreateVaultBlockchainWalletTopic = 'portfolio-wallets-create-vault-blockchain-wallet';

/**
 * Topic for updating vault wallet metadata.
 */
export const walletsUpdateVaultWalletTopic = 'portfolio-wallets-update-vault-wallet';

/**
 * Topic for publishing the final vault creation event.
 */
export const publishCreationEventTopic = 'portfolio-wallets-publish-creation-event';
