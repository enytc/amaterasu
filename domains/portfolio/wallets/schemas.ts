/**
 * Wallet Schemas
 *
 * Defines the Avro schema names for the Wallets domain asynchronous operations.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Contract Safety:** Using explicit schema names ensures that Kafka producers and consumers are aligned on the message structure (e.g., v7 UUIDs, strict types).
 */

export const walletEntrypointSchema = 'domains.portfolio.wallets.schemas.1-entrypoint'; // WHY: Entrypoint schema for initial wallet creation requests.
export const createAccountWalletSchema = 'domains.portfolio.wallets.schemas.2-create-account-wallet'; // WHY: Internal schema for local account record persistence.
export const createAccountBlockchainWalletSchema = 'domains.portfolio.wallets.schemas.3-create-account-blockchain-wallet'; // WHY: Schema for KMS-based blockchain address generation.
export const updateAccountWalletSchema = 'domains.portfolio.wallets.schemas.4-update-account-wallet';
export const createVaultWalletSchema = 'domains.portfolio.wallets.schemas.5-create-vault-wallet';
export const createVaultBlockchainWalletSchema = 'domains.portfolio.wallets.schemas.6-create-vault-blockchain-wallet';
export const updateVaultWalletSchema = 'domains.portfolio.wallets.schemas.7-update-vault-wallet';
export const publishCreationEventSchema = 'domains.portfolio.wallets.schemas.8-publish-creation-event'; // WHY: Final event schema for system-wide notification of wallet maturity.
