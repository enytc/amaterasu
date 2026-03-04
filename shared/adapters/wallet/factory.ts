// Application imports
import { Context } from '@framework/interfaces/context'; // Application context for configuration access.
import { WalletMockProvider } from '@shared/providers/wallet-mock/wallet'; // Mock implementation for testing.
import { MagicProvider } from '@shared/providers/magic/wallet'; // Magic implementation for production/staging.
import { IWalletProvider } from '@shared/adapters/wallet/interface'; // Common interface for all wallet providers.

/**
 * createWalletProvider Factory
 *
 * HOW IT WORKS:
 * This factory is responsible for instantiating the correct wallet provider based on the
 * 'WALLET_PROVIDER' environment variable configuration.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Decoupling:** Keeps the core dependency injection logic clean and unaware of specific provider implementations.
 * 2. **Extensibility:** Makes it easy to add new providers (e.g., Fireblocks, Coinbase) by simply adding a new case here.
 * 3. **Centralization:** Provides a single point of truth for how wallet providers are constructed.
 *
 * @param context The application context containing the global configuration.
 * @returns An instance of a class implementing the IWalletProvider interface.
 * @throws Error if the configured provider is not supported.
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
