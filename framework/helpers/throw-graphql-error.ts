// Module imports
import { GraphQLError } from 'graphql'; // Import the base GraphQLError class to create spec-compliant GraphQL error responses.

/**
 * GraphQLErrorParams Type
 *
 * Defines the parameters needed to construct a rich, frontend-friendly error.
 */
export type GraphQLErrorParams = {
  /**
   * Human-readable message.
   */
  message: string;

  /**
   * Stable machine-readable code (e.g., 'FORBIDDEN').
   */
  code: string;

  /**
   * Domain-specific type (e.g., 'InternalError').
   */
  type: string;

  /**
   * Flag to indicate if the frontend should display this error to the end-user.
   */
  displayable: boolean;

  /**
   * Optional details (e.g., Zod validation issues).
   */
  issues?: Record<string, any>;
};

/**
 * throwGraphQLError Helper
 *
 * Standardizes how errors are returned through the GraphQL gateway.
 *
 * HOW IT WORKS:
 * 1. Instantiates a new `GraphQLError`.
 * 2. Populates the `extensions` field with metadata required by the frontend client (Apollo).
 * 3. Immediately throws, interrupting the resolver execution.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Uniformity:** Ensures all resolvers return the same error structure, allowing for global error handling in the UI.
 * 2. **Security:** By controlling the extensions, we explicitly separate internal error codes from public-facing messages.
 *
 * @param params The error metadata.
 */
export const throwGraphQLError = ({ message, code, type, displayable, issues }: GraphQLErrorParams): never => {
  throw new GraphQLError(message, {
    extensions: {
      code: code,
      type: type,
      validation_errors: issues,
      public: true, // Marker for logging middleware to treat as a business error, not a system crash.
      displayable: displayable,
    },
  });
};
