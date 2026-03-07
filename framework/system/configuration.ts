// Module imports
import { cleanEnv, str } from 'envalid';

/**
 * ISystemConfiguration Interface
 *
 * Defines the structure of the System-specific configuration.
 * This domain handles core infrastructure settings, including security keys.
 */
export interface ISystemConfiguration {
  jws: {
    privateKey: string;
    publicKey: string;
  };
}

/**
 * Internal cache for the validated configuration.
 * Prevents redundant validation calls on every property access.
 */
let cachedConfig: ISystemConfiguration | null = null;

/**
 * Validates environment variables and returns the configuration object.
 * Uses envalid to ensure the application fails fast if keys are missing.
 *
 * @returns The validated ISystemConfiguration object.
 */
const unescape = (val: string): string => val.replace(/^"|"$/g, '').replace(/\\n/g, '\n');

const getValidatedConfig = (): ISystemConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      JWS_PRIVATE_KEY: str(),
      JWS_PUBLIC_KEY: str(),
    });

    cachedConfig = {
      jws: {
        privateKey: unescape(env.JWS_PRIVATE_KEY),
        publicKey: unescape(env.JWS_PUBLIC_KEY),
      },
    };
  }

  return cachedConfig;
};

/**
 * System Domain Configuration
 *
 * HOW IT WORKS:
 * Uses JavaScript getters to trigger validation ONLY when a property is accessed.
 * This "lazy loading" pattern prevents the application from crashing at boot time
 * unless the system domain logic is actually invoked.
 */
export const systemConfig: ISystemConfiguration = {
  get jws() {
    return getValidatedConfig().jws;
  },
};
