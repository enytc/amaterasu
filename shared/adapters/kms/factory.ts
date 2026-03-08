// Application imports
import { Context } from '@framework/interfaces/context'; // Universal execution context.
import { IKMSProvider } from '@shared/adapters/kms/interface'; // KMS provider contract.
import { DopplerProvider } from '@shared/providers/doppler/kms'; // Concrete Doppler KMS implementation.
import { KMSMockProvider } from '@shared/providers/kms-mock/kms'; // Mock provider for local/test environments.

/**
 * createKMSProvider
 *
 * Factory function for resolving the active Key Management System (KMS) provider.
 *
 * HOW IT WORKS:
 * 1. Checks the system configuration to identify the active KMS adapter (e.g., 'doppler').
 * 2. Returns an instantiated instance of the specific provider class.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Dependency Injection:** Centralizes the construction of the KMS, ensuring the rest of the app only sees the interface.
 * 2. **Environment Parity:** Smoothly transitions between a Mock KMS for local/CI tests and a hardened Cloud KMS for production.
 */
export const createKMSProvider = (context: Context): IKMSProvider => {
  const providerType = context.config.providers.adapters.kms;

  switch (providerType) {
    case 'doppler':
      // WHY: Doppler is the preferred secret management platform for this ecosystem.
      return new DopplerProvider(context);

    case 'kms-mock':
      // WHY: Provides a zero-dependency fallback for local development or sandbox tests.
      return new KMSMockProvider(context);

    default:
      // FAIL-FAST: Ensures the system doesn't boot with an invalid security configuration.
      throw new Error(`Unsupported KMS provider: ${providerType}`);
  }
};
