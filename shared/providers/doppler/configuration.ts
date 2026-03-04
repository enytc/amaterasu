// Module imports
import { cleanEnv, str } from 'envalid';

/**
 * IDopplerConfiguration Interface
 *
 * Defines the structure of the Doppler-specific configuration.
 */
export interface IDopplerConfiguration {
  url: string;
}

/**
 * Internal cache for the validated configuration.
 */
let cachedConfig: IDopplerConfiguration | null = null;

/**
 * Validates environment variables and returns the configuration object.
 */
const getValidatedConfig = (): IDopplerConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      KMS_URL: str(),
    });

    cachedConfig = {
      url: env.KMS_URL,
    };
  }

  return cachedConfig;
};

/**
 * Doppler Provider Configuration
 *
 * HOW IT WORKS:
 * Uses JavaScript getters to trigger validation ONLY when a property is accessed.
 */
export const dopplerConfig: IDopplerConfiguration = {
  get url() {
    return getValidatedConfig().url;
  },
};
