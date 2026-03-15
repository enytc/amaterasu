// Module imports
import { cleanEnv, str } from 'envalid'; // Industry-standard utility for safe environment variable parsing. WHY: Ensures a strict schema for ENV access.

/**
 * IBridgeConfiguration
 *
 * Defines the strict structure of environmental secrets required by the Bridge API.
 *
 * WHY:
 * 1. **Schema Integrity:** Ensures that all parts of the application have a consistent view of the Bridge configuration.
 * 2. **Security:** Separates sensitive API keys from the general system config to prevent accidental exposure.
 */
export interface IBridgeConfiguration {
  apiKey: string; // HOW: UUID or Bearer token. WHY: Secret key for bearer authentication.
}

/**
 * cachedConfig
 * WHY: Internal singleton to prevent re-parsing environment variables on every property access.
 */
let cachedConfig: IBridgeConfiguration | null = null;

/**
 * getValidatedConfig
 *
 * Performs strict validation of Bridge-related environment variables.
 *
 * HOW IT WORKS:
 * 1. Uses 'envalid' to ensure required keys exist and match the expected types.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Fail-Fast:** The system should crash during bootstrap if critical integration credentials are missing or malformed.
 */
const getValidatedConfig = (): IBridgeConfiguration => {
  // HOW: Check the internal singleton to see if validation was already performed.
  if (!cachedConfig) {
    // WHY: Isolating Bridge envs ensures that validation errors are specific and easy to debug.
    const env = cleanEnv(process.env, {
      BRIDGE_API_KEY: str(), // WHY: Required to authorize our requests against Bridge.
    });

    // HOW: Map the validated 'envalid' object to our internal interface.
    cachedConfig = {
      apiKey: env.BRIDGE_API_KEY,
    };
  }

  // WHY: Returns the validated and potentially cached configuration object.
  return cachedConfig;
};

/**
 * bridgeConfig
 *
 * Public access point for Bridge configuration with lazy validation.
 *
 * HOW IT WORKS:
 * Uses JavaScript property getters to defer calling 'getValidatedConfig' until a specific property is read.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Resource Efficiency:** Avoids performing regex/validation work unless the service actually intends to call the Bridge API.
 */
export const bridgeConfig: IBridgeConfiguration = {
  // HOW: Use direct proxy getters to trigger validation on demand.
  get apiKey() {
    return getValidatedConfig().apiKey;
  },
};
