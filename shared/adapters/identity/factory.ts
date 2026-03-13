// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Accesses configuration and logging.
import { IIdentityProvider } from '@shared/adapters/identity/interface'; // Identity provider contract. WHY: Ensures factory returns a known interface.
import { DiditIdentityProvider } from '@shared/providers/didit/identity'; // Concrete Didit implementation. WHY: Primary provider for identity verification.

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
  // HOW: Read the identity provider key from the standard ecosystem configuration.
  const providerType = context.config.providers.adapters.identity;

  // HOW: Match the provider type against available concrete implementations.
  switch (providerType) {
    case 'didit':
      // WHY: Returns the Didit implementation as the current system standard for KYC.
      // HOW: Inject the current context to allow the provider to access its specific credentials.
      return new DiditIdentityProvider(context);

    default:
      // FAIL-FAST: Prevent execution if a misconfiguration occurs.
      // WHY: Security services must be correctly configured to prevent unauthorized bypasses.
      throw new Error(`Unsupported Identity provider: ${providerType}`);
  }
};
