// Module imports
import { cleanEnv, str } from 'envalid'; // industry-standard utility for safe environment variable parsing.

/**
 * IMagicConfiguration
 *
 * Defines the strict structure of environmental secrets required by Magic Labs (WaaS).
 *
 * WHY:
 * 1. **Security Context:** Encapsulates the API keys required for custodial wallet operations.
 * 2. **Provider Isolation:** Ensures that Magic-specific keys are only loaded and validated when the Magic adapter is active.
 */
export interface IMagicConfiguration {
  url: string; // The base URL for the Magic Labs API.
  secretKey: string; // Secret key for authenticating management API requests (x-magic-secret-key).
}

/**
 * cachedConfig
 * WHY: Singleton cache to prevent redundant 'process.env' lookups and re-validation cycles.
 */
let cachedConfig: IMagicConfiguration | null = null;

/**
 * getValidatedConfig
 *
 * Performs strict runtime validation of Magic-specific environment variables.
 *
 * HOW IT WORKS:
 * 1. Uses 'envalid' to ensure the required URL and Secret Key are present and well-formed.
 * 2. Caches the resulting configuration object.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Fail-Fast Policy:** We must ensure the provider has valid credentials before attempting any cryptographic wallet operations.
 */
const getValidatedConfig = (): IMagicConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      MAGIC_URL: str(), // WHY: Identifying the Magic endpoint is non-negotiable for wallet operations.
      MAGIC_SECRET_KEY: str(),
    });

    cachedConfig = {
      url: env.MAGIC_URL,
      secretKey: env.MAGIC_SECRET_KEY,
    };
  }

  return cachedConfig;
};

/**
 * magicConfig
 *
 * Public access point for Magic configuration with integrated lazy-loading.
 *
 * HOW IT WORKS:
 * Triggers environment validation only when a business domain accesses a property (e.g., 'magicConfig.secretKey').
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Efficiency:** Prevents the system from failing during bootstrap if Magic is configured but not actively used in the current service context.
 */
export const magicConfig: IMagicConfiguration = {
  get url() {
    return getValidatedConfig().url;
  },
  get secretKey() {
    return getValidatedConfig().secretKey;
  },
};
