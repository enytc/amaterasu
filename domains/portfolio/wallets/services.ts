/**
 * Wallet Services
 *
 * Defines the gRPC service discovery targets for the internal Wallets infrastructure.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Internal Load Balancing:** Using Kubernetes DNS (portfolio-wallets-rpc) allows the framework to distribute requests across the wallets cluster efficiently.
 */

/**
 * walletsRpcTarget
 * WHY: Dedicated gRPC endpoint for high-performance, low-latency wallet operations.
 */
export const walletsRpcTarget = 'portfolio-wallets-rpc:50051';

/**
 * walletsServiceName
 * WHY: Logical service identifier used for proto-buffer binding.
 */
export const walletsServiceName = 'WalletService';

/**
 * kmsRpcTarget
 * WHY: Dedicated gRPC endpoint for KMS operations.
 */
export const kmsRpcTarget = 'portfolio-wallets-kms-rpc:50051';

/**
 * kmsServiceName
 * WHY: Logical service identifier used for KmsService binding.
 */
export const kmsServiceName = 'KmsService';
