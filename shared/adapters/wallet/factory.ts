// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context for bootstrapping.
import { IWalletProvider } from '@shared/adapters/wallet/interface'; // Shared wallet provider contract.
import { MagicProvider } from '@shared/providers/magic/wallet'; // Production-grade custodial wallet provider.
import { WalletMockProvider } from '@shared/providers/wallet-mock/wallet'; // Local mock implementation for developer sandboxes.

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
  const providerType = context.config.providers.adapters.wallet;

  switch (providerType) {
    case 'wallet-mock':
      // Instantiate the Mock provider for testing or local development.
      return new WalletMockProvider(context);

    case 'magic':
      // Instantiate the Magic provider for production or TEE-enabled environments.
      return new MagicProvider(context);

    default:
      // Fail fast if an invalid or unsupported provider is configured.
      throw new Error(`Unsupported wallet provider: ${providerType}`);
  }
};
