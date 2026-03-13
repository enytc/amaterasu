// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Requires access to configuration logic.
import { IKMSProvider } from '@shared/adapters/kms/interface'; // KMS provider contract. WHY: Defines the return type for the factory.
import { InfisicalProvider } from '@shared/providers/infisical/kms'; // Concrete Infisical KMS implementation. WHY: Used in production environments.
import { KMSMockProvider } from '@shared/providers/kms-mock/kms'; // Mock provider for local/test environments. WHY: Ensures zero-dependency development.

/**
 * createKMSProvider
 *
 * Factory function for resolving the active Key Management System (KMS) provider.
 *
 * HOW IT WORKS:
 * 1. Checks the system configuration to identify the active KMS adapter (e.g., 'infisical').
 * 2. Returns an instantiated instance of the specific provider class.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Dependency Injection:** Centralizes the construction of the KMS, ensuring the rest of the app only sees the interface.
 * 2. **Environment Parity:** Smoothly transitions between a Mock KMS for local/CI tests and a hardened Cloud KMS for production.
 */
export const createKMSProvider = (context: Context): IKMSProvider => {
  // HOW: Read the provider type from the system-wide configuration object.
  const providerType = context.config.providers.adapters.kms;

  // HOW: Branch logic based on the configured adapter name.
  switch (providerType) {
    case 'infisical':
      // WHY: Infisical is the preferred secret management platform for this ecosystem.
      // HOW: Instantiate the production-grade provider with the current execution context.
      return new InfisicalProvider(context);

    case 'kms-mock':
      // WHY: Provides a zero-dependency fallback for local development or sandbox tests.
      // HOW: Instantiate the in-memory provider to bypass external network requirements.
      return new KMSMockProvider(context);

    default:
      // FAIL-FAST: Ensures the system doesn't boot with an invalid security configuration.
      // WHY: Prevents undefined behavior if a developer misconfigures the adapter type.
      throw new Error(`Unsupported KMS provider: ${providerType}`);
  }
};
