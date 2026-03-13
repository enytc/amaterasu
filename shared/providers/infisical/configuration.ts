// Module imports
import { cleanEnv, str } from 'envalid'; // industry-standard utility for safe environment variable parsing.

/**
 * IInfisicalConfiguration
 *
 * Defines the strict structure of environmental secrets required to interact with Infisical.
 *
 * WHY:
 * 1. **Infrastructure Safety:** Ensures the KMS endpoints and credentials are available before any cryptographic operations are attempted.
 * 2. **Context Isolation:** Separates KMS-specific variables from the general system config for cleaner dependency management.
 */
export interface IInfisicalConfiguration {
  clientId: string; // The Machine Identity Client ID for Infisical.
  clientSecret: string; // The Machine Identity Client Secret for Infisical.
  projectId: string; // The Project ID where secrets are stored.
  kmsKeyId: string; // The KMS Key ID for encryption operations.
}

/**
 * cachedConfig
 * WHY: Singleton to avoid redundant I/O and parsing of 'process.env' on every property read.
 */
let cachedConfig: IInfisicalConfiguration | null = null;

/**
 * getValidatedConfig
 *
 * Validates the presence and format of Infisical-related environment variables.
 *
 * HOW IT WORKS:
 * 1. Uses 'envalid' to ensure MUST-HAVE variables exist.
 * 2. Returns a cached configuration object if already validated.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Fail-Fast:** Security-critical infrastructure should lack no required credentials at runtime.
 */
const getValidatedConfig = (): IInfisicalConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      INFISICAL_CLIENT_ID: str(), // WHY: Identifying the machine identity is non-negotiable.
      INFISICAL_CLIENT_SECRET: str(), // WHY: Authenticating the machine identity is required.
      INFISICAL_PROJECT_ID: str(), // WHY: Identifying the Infisical project is necessary for scope.
      INFISICAL_KMS_KEY_ID: str(), // WHY: Identifying the KMS key is necessary for encryption operations.
    });

    cachedConfig = {
      clientId: env.INFISICAL_CLIENT_ID,
      clientSecret: env.INFISICAL_CLIENT_SECRET,
      projectId: env.INFISICAL_PROJECT_ID,
      kmsKeyId: env.INFISICAL_KMS_KEY_ID,
    };
  }

  return cachedConfig;
};

/**
 * infisicalConfig
 *
 * Public access point for Infisical config with lazy validation logic.
 *
 * HOW IT WORKS:
 * Deploys getters to trigger 'getValidatedConfig' only when the KMS provider is actually instantiated.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Efficiency:** Prevents unnecessary overhead during startup for services that do not require KMS connectivity.
 */
export const infisicalConfig: IInfisicalConfiguration = {
  get clientId() {
    return getValidatedConfig().clientId;
  },
  get clientSecret() {
    return getValidatedConfig().clientSecret;
  },
  get projectId() {
    return getValidatedConfig().projectId;
  },
  get kmsKeyId() {
    return getValidatedConfig().kmsKeyId;
  },
};
