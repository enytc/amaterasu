/**
 * Defines the gRPC service targets for the Wallets domain.
 * These targets point to the internal Kubernetes services.
 */

/**
 * Target for the Wallets internal gRPC service.
 */
export const walletsRpcTarget = 'portfolio-wallets-rpc:50051';

/**
 * Service name for the Wallets domain.
 */
export const walletsServiceName = 'WalletService';
