// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context.
import { IIdentityProvider } from '@shared/adapters/identity/interface'; // Identity provider contract.
import { DiditIdentityProvider } from '@shared/providers/didit/identity'; // Concrete Didit implementation.

/**
 * createIdentityProvider
 *
 * Factory function for resolving the active Identity provider instance.
 *
 * HOW IT WORKS:
 * 1. Retrieves the configured provider type from the system configuration.
 * 2. Instantiates the corresponding concrete class (e.g., DiditIdentityProvider).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Inversion of Control:** Allows the framework to manage provider lifecycles through the context.
 * 2. **Extensibility:** New providers can be added by simply updating the factory and config, with zero changes to business domains.
 */
export const createIdentityProvider = (context: Context): IIdentityProvider => {
  const providerType = context.config.providers.adapters.identity;

  switch (providerType) {
    case 'didit':
      // WHY: Returns the Didit implementation as the current system standard.
      return new DiditIdentityProvider(context);

    default:
      // FAIL-FAST: Prevent execution if a misconfiguration occurs.
      throw new Error(`Unsupported Identity provider: ${providerType}`);
  }
};
