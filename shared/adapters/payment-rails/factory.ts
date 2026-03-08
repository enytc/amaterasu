// Application imports
import { Context } from '@framework/interfaces/context'; // Application context for configuration access.
import { IPaymentRailsProvider } from '@shared/adapters/payment-rails/interface'; // Common interface for all providers.
import { BridgePaymentRailsProvider } from '@shared/providers/bridge/payment-rails'; // Bridge implementation of the provider.

/**
 * createPaymentRailsProvider
 *
 * Factory function for resolving the active Payment Rails (KYC) provider.
 *
 * HOW IT WORKS:
 * 1. Reads the configured provider identifier from the system context.
 * 2. Instantiates the corresponding concrete implementation class.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Vendor Decoupling:** The domain layer remains completely unaware of which external API is actually being called.
 * 2. **Maintainability:** New payment rails can be added with minimal friction by merely extending the factory and mapping.
 */
export const createPaymentRailsProvider = (context: Context): IPaymentRailsProvider => {
  const providerType = context.config.providers.adapters.paymentRails;

  switch (providerType) {
    case 'bridge':
      // Instantiate the Bridge provider with the current context.
      return new BridgePaymentRailsProvider(context);

    default:
      // Fail fast if an invalid or unsupported provider is configured.
      throw new Error(`Unsupported Payment Rails provider: ${providerType}`);
  }
};
