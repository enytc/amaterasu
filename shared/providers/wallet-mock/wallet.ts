// Module imports
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'; // Tools for real Ethereum account generation.

// Application imports
import { generateUUID } from '@framework/helpers/uuid'; // Helper to generate unique identifiers.
import { Context } from '@framework/interfaces/context'; // Application context for environment access.
import { CreatedWallet, CreatedWalletGroup, CreateWalletOptions, IWalletProvider } from '@shared/adapters/wallet/interface'; // Provider interface and types.
import { maskData } from '@framework/helpers/mask-data'; // Data masking helper.

/**
 * WalletMockProvider Class
 *
 * A simulated wallet provider used for local development and testing.
 * Implements the IWalletProvider interface using 'viem' to generate real Ethereum addresses.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Realism:** Uses 'viem' to generate valid Ethereum addresses, ensuring compatibility with other tools.
 * 2. **Speed:** Instant response time as it generates keys locally without external calls.
 * 3. **Ethereum Sepolia:** Specifically configured to simulate wallets for the Sepolia testnet.
 */
export class WalletMockProvider implements IWalletProvider {
  private readonly context: Context;

  /**
   * Initializes the Mock provider.
   *
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * Creates a new simulated Wallet Group.
   *
   * @param resourceId The customer-provided resource ID for the wallet group.
   * @returns A promise resolving to the created wallet group details.
   */
  public async createWalletGroup(resourceId: string): Promise<CreatedWalletGroup> {
    this.context.logger.debug({ resourceId }, 'MOCK: Creating simulated wallet group');

    return {
      id: generateUUID(),
      metadata: {
        resourceId,
      },
    };
  }

  /**
   * Generates a new real Ethereum wallet for simulated use.
   *
   * @param options Configuration for the new wallet.
   * @returns A promise resolving to wallet details.
   */
  public async createWallet(options: CreateWalletOptions): Promise<CreatedWallet> {
    // Determine the simulated network based on the environment.
    const network = this.context.config.core.environment.isProd ? 'mainnet' : 'sepolia';

    // Generate a real Ethereum private key and account using viem.
    // This ensures the addresses returned are cryptographically valid.
    const privateKey = generatePrivateKey();
    const account = privateKeyToAccount(privateKey);

    // Log the operation for developer visibility.
    // We log the address and network, but NOT the private key in a production context.
    this.context.logger.debug({ options: maskData(options), network, address: account.address }, 'MOCK: Generated real Ethereum wallet address');

    // Return a payload that mirrors the structure of a real provider response.
    return {
      id: generateUUID(), // Unique provider-side ID (simulated).
      publicAddress: account.address,
      network: network,
      walletGroupId: options.walletGroupId,
      accessKey: generateUUID().replace(/-/g, ''), // Simulated access key
      recoveryKey: generateUUID().replace(/-/g, ''), // Simulated recovery key
      metadata: {
        resourceId: options.resourceId,
      },
    };
  }

  /**
   * Simulated retrieval of a wallet group ID.
   * Always returns a fresh UUID to simulate success in mock environments.
   *
   * @param resourceId The resource ID to search for.
   * @returns A promise resolving to a generated UUID.
   */
  public async getWalletGroupId(resourceId: string): Promise<string | null> {
    this.context.logger.debug({ resourceId }, 'MOCK: Retrieving simulated wallet group ID');
    return generateUUID();
  }
}
