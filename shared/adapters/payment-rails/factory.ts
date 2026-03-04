// Application imports
import { Context } from '@framework/interfaces/context'; // Application context for configuration access.
import { BridgePaymentRailsProvider } from '@shared/providers/bridge/payment-rails'; // Bridge implementation of the provider.
import { IPaymentRailsProvider } from '@shared/adapters/payment-rails/interface'; // Common interface for all providers.

/**
 * createPaymentRailsProvider Factory
 *
 * HOW IT WORKS:
 * This factory is responsible for instantiating the correct Payment Rails provider based on the
 * 'PAYMENT_RAILS_PROVIDER' environment variable configuration.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Decoupling:** Keeps the core dependency injection logic clean and unaware of specific provider implementations.
 * 2. **Extensibility:** Makes it easy to add new providers (e.g., Sumsub, Onfido) by simply adding a new case here.
 * 3. **Centralization:** Provides a single point of truth for how Payment Rails providers are constructed.
 *
 * @param context The application context containing the global configuration.
 * @returns An instance of a class implementing the IPaymentRailsProvider interface.
 * @throws Error if the configured provider is not supported.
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
