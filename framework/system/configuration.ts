// Module imports
import { cleanEnv, str } from 'envalid'; // Schema-based environment variable validator for Node.js.

/**
 * ISystemConfiguration Interface
 *
 * Defines the contract for core system infrastructure settings.
 *
 * WHY:
 * 1. **Security:** Centralizes access to mission-critical cryptographic keys.
 * 2. **Type Safety:** Ensures that the application fails fast if REQUIRED environment variables are missing.
 */
export interface ISystemConfiguration {
  jws: {
    privateKey: string;
    publicKey: string;
  };
}

/**
 * Internal Cache
 * WHY: High-performance access to environment variables by avoiding redundant validation.
 */
let cachedConfig: ISystemConfiguration | null = null;

/**
 * getValidatedConfig
 * HOW: Uses 'envalid' to strictly sanitize and typeset raw process.env inputs.
 */
const getValidatedConfig = (): ISystemConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      JWS_PRIVATE_KEY: str(),
      JWS_PUBLIC_KEY: str(),
    });

    cachedConfig = {
      jws: {
        privateKey: env.JWS_PRIVATE_KEY,
        publicKey: env.JWS_PUBLIC_KEY,
      },
    };
  }

  return cachedConfig;
};

/**
 * systemConfig
 *
 * Distributed configuration object for the System domain.
 *
 * HOW IT WORKS:
 * Uses ES6 getters to implement "Lazy Loading". Validation only occurs if the property is actually used.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Efficiency:** Reduces startup overhead by deferring validation.
 * 2. **Resilience:** Prevents circular dependency crashes during the bootstrap phase.
 */
export const systemConfig: ISystemConfiguration = {
  get jws() {
    return getValidatedConfig().jws;
  },
};
