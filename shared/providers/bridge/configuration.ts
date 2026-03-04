// Module imports
import { cleanEnv, str } from 'envalid';

/**
 * IBridgeConfiguration Interface
 *
 * Defines the structure of the Bridge-specific configuration.
 */
export interface IBridgeConfiguration {
  url: string;
  apiKey: string;
  endorsements: string[];
}

/**
 * Internal cache for the validated configuration.
 */
let cachedConfig: IBridgeConfiguration | null = null;

/**
 * Validates environment variables and returns the configuration object.
 */
const getValidatedConfig = (): IBridgeConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      BRIDGE_URL: str(),
      BRIDGE_API_KEY: str(),
      BRIDGE_ENDORSEMENTS: str(),
    });

    cachedConfig = {
      url: env.BRIDGE_URL,
      apiKey: env.BRIDGE_API_KEY,
      endorsements: env.BRIDGE_ENDORSEMENTS.split(','),
    };
  }

  return cachedConfig;
};

/**
 * Bridge Provider Configuration
 *
 * HOW IT WORKS:
 * Uses JavaScript getters to trigger validation ONLY when a property is accessed.
 */
export const bridgeConfig: IBridgeConfiguration = {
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
