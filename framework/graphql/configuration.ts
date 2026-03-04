// Module imports
import { cleanEnv, str } from 'envalid';

/**
 * IGraphQLConfiguration Interface
 *
 * Defines the structure of the GraphQL-specific configuration,
 * including JWS settings for authentication and authorization.
 */
export interface IGraphQLConfiguration {
  jws: {
    issuer: string;
    audience: string;
    expirationDate: string;
  };
}

/**
 * Internal cache for the validated configuration.
 */
let cachedConfig: IGraphQLConfiguration | null = null;

/**
 * Validates environment variables and returns the configuration object.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * Wrapping 'envalid' in a function prevents side-effects during
 * module evaluation, ensuring secrets are only required when accessed.
 */
const getValidatedConfig = (): IGraphQLConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      // JWS (JSON Web Signature)
      JWS_ISSUER: str(),
      JWS_AUDIENCE: str(),
      JWS_EXPIRATION_DATE: str(),
    });

    cachedConfig = {
      jws: {
        issuer: env.JWS_ISSUER,
        audience: env.JWS_AUDIENCE,
        expirationDate: env.JWS_EXPIRATION_DATE,
      },
    };
  }

  return cachedConfig;
};

/**
 * GraphQL Configuration
 *
 * HOW IT WORKS:
 * Uses JavaScript getters to trigger validation ONLY when a property is accessed.
 */
export const graphqlConfig: IGraphQLConfiguration = {
  get jws() {
    return getValidatedConfig().jws;
  },
};
