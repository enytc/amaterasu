// Module imports
import { cleanEnv, str } from 'envalid'; // industry-standard utility for safe environment variable parsing. WHY: Prevents illegal runtime states due to missing ENV vars.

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
  url: string; // HOW: FQDN string. WHY: The base URL for the Magic Labs API.
  secretKey: string; // HOW: Private string. WHY: Secret key for authenticating management API requests (x-magic-secret-key).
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
  // HOW: Check the internal singleton for cached configuration.
  if (!cachedConfig) {
    // HOW: Clean and validate the process environment using the defined schema.
    const env = cleanEnv(process.env, {
      MAGIC_URL: str(), // WHY: Identifying the Magic endpoint is non-negotiable for wallet operations.
      MAGIC_SECRET_KEY: str(), // WHY: Authorizes our application to perform administrative wallet actions.
    });

    // HOW: Map the validated environment variables to the internal configuration object.
    cachedConfig = {
      url: env.MAGIC_URL,
      secretKey: env.MAGIC_SECRET_KEY,
    };
  }

  // WHY: Returns the safe, validated configuration singleton.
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
  // HOW: Proxies property access to the validation logic on-demand.
  get url() {
    return getValidatedConfig().url;
  },
  get secretKey() {
    return getValidatedConfig().secretKey;
  },
};
