// Module imports
import { cleanEnv, str } from 'envalid'; // Schema-based validation for environment variables to ensure system stability.

/**
 * IGraphQLConfiguration Interface
 *
 * Defines the formal contract for GraphQL-specific settings.
 *
 * WHY THIS EXISTS:
 * Centralizing GraphQL configuration ensures that all components (server, resolvers, directives)
 * have a type-safe, single source of truth for critical parameters like authentication metadata.
 */
export interface IGraphQLConfiguration {
  jws: {
    issuer: string; // WHY: Validates the 'iss' claim in incoming JWTs for multi-tenant safety.
    audience: string; // WHY: Ensures the token was intended specifically for this API gateway.
    expirationDate: string; // WHY: Defines the default TTL for newly issued tokens in the gateway.
  };
}

/**
 * Internal cache for the validated configuration.
 * WHY: Parsing 'process.env' and running 'envalid' is relatively expensive; we cache the result for O(1) subsequent access.
 */
let cachedConfig: IGraphQLConfiguration | null = null;

/**
 * getValidatedConfig
 *
 * Internally validates and constructs the configuration object from environment variables.
 *
 * HOW IT WORKS:
 * 1. Checks if the config is already in the 'cachedConfig' singleton.
 * 2. If not, uses 'envalid.cleanEnv' to strictly validate required variables against a schema.
 * 3. Populates 'cachedConfig' with the validated results.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Fail-Fast:** Using 'envalid' ensures the process crashes immediately if a required variable is missing, preventing ghost bugs.
 * 2. **Lazy Initialization:** We only perform validation when a property is actually requested, keeping application startup lean.
 *
 * @returns Validated IGraphQLConfiguration.
 */
const getValidatedConfig = (): IGraphQLConfiguration => {
  // Guard: Return cached version if already initialized.
  if (!cachedConfig) {
    // Validate JWS environment variables specifically for the GraphQL layer.
    const env = cleanEnv(process.env, {
      JWS_ISSUER: str(), // Required: The identity of the token issuer.
      JWS_AUDIENCE: str(), // Required: The intended recipient of the token.
      JWS_EXPIRATION_DATE: str(), // Required: Human-readable duration (e.g., '7d').
    });

    // Construct the final configuration object.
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
 * graphqlConfig
 *
 * Publicly exported configuration object utilizing getters for reactive validation.
 *
 * HOW IT WORKS:
 * We use a standard object with a getter for 'jws' that delegates to 'getValidatedConfig'.
 *
 * WHY: This pattern allows us to export a constant that feels like a plain object
 * but maintains the benefits of lazy, on-demand validation and encapsulation.
 */
export const graphqlConfig: IGraphQLConfiguration = {
  get jws() {
    return getValidatedConfig().jws;
  },
};
