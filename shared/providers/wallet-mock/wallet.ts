// Module imports
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'; // Standard tools for real Ethereum account generation. WHY: Ensures local addresses match blockchain standards.

// Application imports
import { maskData } from '@framework/helpers/mask-data'; // Utility to sanitize sensitive PII from logs. WHY: Prevents PII leakage in debug streams.
import { generateUUID } from '@framework/helpers/uuid'; // Helper to generate unique identifiers for mock resources. WHY: Provides persistent-like handles for mocking.
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Essential for logging and environment-aware branching.
import { CreatedWallet, CreatedWalletGroup, CreateWalletOptions, IWalletProvider } from '@shared/adapters/wallet/interface'; // Abstract wallet contract and DTOs. WHY: Defines the schema for our mock.

/**
 * WalletMockProvider
 *
 * High-performance simulated wallet orchestrator for local development and testing.
 *
 * HOW IT WORKS:
 * Implements the 'IWalletProvider' contract by locally generating cryptographically valid Ethereum accounts using 'viem'.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **High Fidelity:** Uses real ECC math to ensure generated addresses are valid (checksums, formats) across all Ethereum-based tools.
 * 2. **Environment Parity:** Dynamically adjusts the target network (Sepolia/Mainnet) based on the current context config.
 * 3. **Speed:** Provides sub-millisecond wallet "creation" since no network I/O is involved.
 */
export class WalletMockProvider implements IWalletProvider {
  private readonly context: Context; // Ref to global context. WHY: Mandatory for traceable operations.

  /**
   * constructor
   * WHY: Injects context to enable structured, traceable logging of simulated wallet events.
   */
  constructor(context: Context) {
    // HOW: Assign the core application context to the local instance.
    this.context = context;
  }

  /**
   * createWalletGroup
   *
   * Provisions a simulated logical container for wallets.
   *
   * HOW IT WORKS:
   * Generates a random UUID to represent the group and returns it associated with the 'resourceId'.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Simplicity:** In a mock environment, we don't need persistent group validation, a simple unique ID suffices for testing.
   */
  public async createWalletGroup(resourceId: string): Promise<CreatedWalletGroup> {
    // HOW: Log the mock operation intent.
    this.context.logger.debug({ resourceId }, 'MOCK: Creating simulated wallet group');

    // WHY: Returns a fresh unique ID to simulate successful provisioning.
    return {
      id: generateUUID(),
      metadata: {
        resourceId,
      },
    };
  }

  /**
   * createWallet
   *
   * Provisions a real (but simulated) Ethereum account.
   *
   * HOW IT WORKS:
   * 1. Uses 'viem' to generate a secure random private key and its corresponding public address.
   * 2. Returns a 'CreatedWallet' payload mirroring the structure of third-party providers.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Security:** While this is a mock, we still generate a 'privateKey' but immediately discard it after account derivation, logging only the address.
   */
  public async createWallet(options: CreateWalletOptions): Promise<CreatedWallet> {
    // HOW: Determines the simulated network context based on the current environment.
    const network = this.context.config.core.environment.isProd ? 'mainnet' : 'sepolia';

    // HOW: Execute the cryptographic derivation flow.
    const privateKey = generatePrivateKey(); // WHY: Secure random entropy.
    const account = privateKeyToAccount(privateKey); // WHY: Maps the key to its public blockchain identity.

    // HOW: Audit the mock creation with PII masking.
    this.context.logger.debug({ options: maskData(options), network, address: account.address }, 'MOCK: Generated real Ethereum wallet address');

    // WHY: Returns the derived data in the standardized domain DTO.
    return {
      id: generateUUID(), // simulated provider ID.
      publicAddress: account.address, // WHY: The valid derived address.
      network: network, // WHY: The target execution network.
      walletGroupId: options.walletGroupId,
      accessKey: generateUUID().replace(/-/g, ''), // simulated access token.
      recoveryKey: generateUUID().replace(/-/g, ''), // simulated recovery token.
      metadata: {
        resourceId: options.resourceId,
      },
    };
  }

  /**
   * getWalletGroupId
   *
   * Simulates looking up an existing wallet group.
   *
   * HOW IT WORKS:
   * Returns a fresh UUID to bypass existence checks and allow unrestricted testing of wallet creation flows.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Developer Productivity:** Prevents "Group Not Found" errors during local development, allowing testers to focus on wallet logic.
   */
  public async getWalletGroupId(resourceId: string): Promise<string | null> {
    // HOW: Trace the lookup attempt.
    this.context.logger.debug({ resourceId }, 'MOCK: Retrieving simulated wallet group ID');
    // WHY: In mock mode, we always assume the group exists or is ready to be used.
    return generateUUID();
  }
}
