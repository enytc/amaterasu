// Application imports
import { Context } from '@framework/interfaces/context';
import { IKMSProvider } from '@shared/adapters/kms/interface';
import { DopplerProvider } from '@shared/providers/doppler/kms';
import { KMSMockProvider } from '@shared/providers/kms-mock/kms';

/**
 * createKMSProvider Factory
 *
 * HOW IT WORKS:
 * This factory is responsible for instantiating the correct KMS provider based on the
 * 'KMS_PROVIDER' environment variable configuration.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Decoupling:** Keeps the core dependency injection logic clean and unaware of specific provider implementations.
 * 2. **Extensibility:** Makes it easy to add new providers (e.g., AWS KMS, Google Cloud KMS) by simply adding a new case here.
 * 3. **Centralization:** Provides a single point of truth for how KMS providers are constructed.
 *
 * @param context The application context containing the global configuration.
 * @returns An instance of a class implementing the IKMSProvider interface.
 * @throws Error if the configured provider is not supported.
 */
export const createKMSProvider = (context: Context): IKMSProvider => {
  const providerType = context.config.providers.adapters.kms;

  switch (providerType) {
    case 'doppler':
      // Instantiate the Vault provider (production/default).
      return new DopplerProvider(context);

    case 'kms-mock':
      // Instantiate the in-memory mock provider for testing or local development.
      return new KMSMockProvider(context);

    default:
      // Fail fast if an invalid or unsupported provider is configured.
      throw new Error(`Unsupported KMS provider: ${providerType}`);
  }
};
