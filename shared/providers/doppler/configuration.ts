// Module imports
import { cleanEnv, str } from 'envalid'; // industry-standard utility for safe environment variable parsing.

/**
 * IDopplerConfiguration
 *
 * Defines the strict structure of environmental secrets required to interact with Doppler.
 *
 * WHY:
 * 1. **Infrastructure Safety:** Ensures the KMS endpoint is available before any cryptographic operations are attempted.
 * 2. **Context Isolation:** Separates KMS-specific variables from the general system config for cleaner dependency management.
 */
export interface IDopplerConfiguration {
  url: string; // The base URL for the Doppler Managed Secret Service.
}

/**
 * cachedConfig
 * WHY: Singleton to avoid redundant I/O and parsing of 'process.env' on every property read.
 */
let cachedConfig: IDopplerConfiguration | null = null;

/**
 * getValidatedConfig
 *
 * Validates the presence and format of Doppler-related environment variables.
 *
 * HOW IT WORKS:
 * 1. Uses 'envalid' to ensure MUST-HAVE variables exist.
 * 2. Returns a cached configuration object if already validated.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Fail-Fast:** Security-critical infrastructure should lack no required credentials at runtime.
 */
const getValidatedConfig = (): IDopplerConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      KMS_URL: str(), // WHY: Identifying the Doppler endpoint is non-negotiable for KMS operations.
    });

    cachedConfig = {
      url: env.KMS_URL,
    };
  }

  return cachedConfig;
};

/**
 * dopplerConfig
 *
 * Public access point for Doppler config with lazy validation logic.
 *
 * HOW IT WORKS:
 * Deploys getters to trigger 'getValidatedConfig' only when the KMS provider is actually instantiated.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Efficiency:** Prevents unnecessary overhead during startup for services that do not require KMS connectivity (e.g., simple health checks).
 */
export const dopplerConfig: IDopplerConfiguration = {
  get url() {
    return getValidatedConfig().url;
  },
};
