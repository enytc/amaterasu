// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Requires access to bootstrapping and config.
import { IWalletProvider } from '@shared/adapters/wallet/interface'; // Shared wallet provider contract. WHY: Defines the mandatory interface for all implementations.
import { MagicProvider } from '@shared/providers/magic/wallet'; // Production-grade custodial provider. WHY: Primary provider for production WaaS.
import { WalletMockProvider } from '@shared/providers/wallet-mock/wallet'; // Local mock implementation. WHY: Used for testing without external API calls.

/**
 * createWalletProvider
 *
 * Factory function for resolving the active Wallet (Custodial/WaaS) provider.
 *
 * HOW IT WORKS:
 * 1. Checks the system configuration for the active wallet adapter identifier.
 * 2. Returns an instantiated instance of the target provider class (e.g., MagicProvider).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Vendor Agility:** Allows the ecosystem to switch between farklı WaaS providers without code changes in the domain layer.
 * 2. **Environment Isolation:** Facilitates safe local testing by defaulting to a Mock provider when cloud services are unavailable.
 */
export const createWalletProvider = (context: Context): IWalletProvider => {
  // HOW: Read the current enabled wallet adapter from the application configuration.
  const providerType = context.config.providers.adapters.wallet;

  // HOW: Use a static switch to instantiate the correct provider class.
  switch (providerType) {
    case 'wallet-mock':
      // WHY: Mocking allows full local development without incurring WaaS costs or network latency.
      // HOW: Instantiate the local mock with the context injected.
      return new WalletMockProvider(context);

    case 'magic':
      // WHY: Magic provides a secure, custodial infrastructure for managing keys in production.
      // HOW: Instantiate the production provider with its specific dependencies.
      return new MagicProvider(context);

    default:
      // FAIL-FAST: Kill the startup process if the provider configuration is invalid.
      // WHY: Cryptographic services are mandatory for financial operations.
      throw new Error(`Unsupported wallet provider: ${providerType}`);
  }
};
