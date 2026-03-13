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
  url: string; // HOW: FQDN string. WHY: The base URL for the Bridge API (Sandbox or Production).
  apiKey: string; // HOW: UUID or Bearer token. WHY: Secret key for bearer authentication.
  endorsements: string[]; // HOW: Array of strings. WHY: Specific Bridge endorsements required for our account type.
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
 * 2. Transforms raw strings (like comma-separated endorsements) into typed structures.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Fail-Fast:** The system should crash during bootstrap if critical integration credentials are missing or malformed.
 */
const getValidatedConfig = (): IBridgeConfiguration => {
  // HOW: Check the internal singleton to see if validation was already performed.
  if (!cachedConfig) {
    // WHY: Isolating Bridge envs ensures that validation errors are specific and easy to debug.
    const env = cleanEnv(process.env, {
      BRIDGE_URL: str(), // WHY: Required to route API calls to the Bridge gateway.
      BRIDGE_API_KEY: str(), // WHY: Required to authorize our requests against Bridge.
      BRIDGE_ENDORSEMENTS: str(), // WHY: Defines the legal permissions for our Bridge customer accounts.
    });

    // HOW: Map the validated 'envalid' object to our internal interface.
    cachedConfig = {
      url: env.BRIDGE_URL,
      apiKey: env.BRIDGE_API_KEY,
      endorsements: env.BRIDGE_ENDORSEMENTS.split(','), // HOW: Splits CSV from ENV into a usable array.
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
  get url() {
    return getValidatedConfig().url;
  },
  get apiKey() {
    return getValidatedConfig().apiKey;
  },
  get endorsements() {
    return getValidatedConfig().endorsements;
  },
};
