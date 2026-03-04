// Module imports
import { cleanEnv, str } from 'envalid';

/**
 * IMagicConfiguration Interface
 *
 * Defines the structure of the Magic-specific configuration.
 */
export interface IMagicConfiguration {
  url: string;
  secretKey: string;
}

/**
 * Internal cache for the validated configuration.
 */
let cachedConfig: IMagicConfiguration | null = null;

/**
 * Validates environment variables and returns the configuration object.
 */
const getValidatedConfig = (): IMagicConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      MAGIC_URL: str(),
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
 * Magic Provider Configuration
 *
 * HOW IT WORKS:
 * Uses JavaScript getters to trigger validation ONLY when a property is accessed.
 */
export const magicConfig: IMagicConfiguration = {
  get url() {
    return getValidatedConfig().url;
  },
  get secretKey() {
    return getValidatedConfig().secretKey;
  },
};
