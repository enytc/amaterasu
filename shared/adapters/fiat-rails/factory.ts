// Application imports
import { Context } from '@framework/interfaces/context'; // Application context. WHY: Provides access to configuration and infrastructure dependencies.
import { IFiatRailsProvider } from '@shared/adapters/fiat-rails/interface'; // Common interface. WHY: Defines the mandatory SDK capabilities.
import { BridgeFiatRailsProvider } from '@shared/providers/bridge/fiat-rails'; // Bridge implementation. WHY: Specific logic for the Bridge.xyz integration.

/**
 * createFiatRailsProvider
 *
 * Factory function for resolving the active Fiat Rails (KYC) provider.
 *
 * HOW IT WORKS:
 * 1. Reads the configured provider identifier from the system context.
 * 2. Instantiates the corresponding concrete implementation class.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Vendor Decoupling:** The domain layer remains completely unaware of which external API is actually being called.
 * 2. **Maintainability:** New fiat rails can be added with minimal friction by merely extending the factory and mapping.
 */
export const createFiatRailsProvider = (context: Context): IFiatRailsProvider => {
  // HOW: Retrieve the adapter key from the 'providers' block in the global config.
  const providerType = context.config.providers.adapters.fiatRails;

  // HOW: Use a switch statement to resolve the name to a concrete constructor.
  switch (providerType) {
    case 'bridge':
      // WHY: Bridge is our primary bridge between fiat and crypto rails.
      // HOW: Instantiate the provider with the standard application context.
      return new BridgeFiatRailsProvider(context);

    default:
      // FAIL-FAST: Fail fast if an invalid or unsupported provider is configured.
      // WHY: Fiat operations are too critical to allow fallback to soft errors or undefined states.
      throw new Error(`Unsupported Fiat Rails provider: ${providerType}`);
  }
};
