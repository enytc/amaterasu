// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error'; // Infrastructure helper to standardize GraphQL error responses.
import { throwGrpcError } from '@framework/helpers/throw-grpc-error'; // Infrastructure helper to standardize gRPC error responses according to Google's API guidelines.

// Module imports
import * as grpc from '@grpc/grpc-js'; // Node.js gRPC library for handling status codes and metadata.
import * as z from 'zod'; // Runtime schema validation library with static type inference.

/**
 * ValidatorMode
 *
 * Defines the operational context for the validator.
 * WHY: The same domain logic might be triggered via GraphQL (Gateway) or gRPC (Inter-service),
 * and they require fundamentally different error reporting formats.
 */
export enum ValidatorMode {
  GraphQL, // HOW: Formats errors for Apollo Server consumption.
  gRPC, // HOW: Formats errors for peer services using gRPC status codes.
}

/**
 * validateInput
 *
 * An asynchronous, generic validator that marries Zod schemas with framework error handling.
 *
 * HOW IT WORKS:
 * 1. Takes a schema and an input payload.
 * 2. Attempts to parse the input; if successful, returns the strictly-typed object.
 * 3. If a ZodError occurs, it branches based on the ValidatorMode.
 * 4. Maps Zod's internal 'issues' array into the requested protocol-specific error helper.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Dryness:** Centralizes the logic for validation so that individual domain implementations don't need catch blocks for Zod errors.
 * 2. **Type Safety:** By using generics (<T>), we ensure the calling code receives a typed object that matches its expectations.
 * 3. **Protocol Abstraction:** Allows business logic to remain agnostic of whether it's being called via REST, GraphQL, or gRPC.
 * 4. **Displayable Errors:** We explicitly set 'displayable: true' for validation errors because they are inherently actionable by the end user.
 *
 * @param mode The target execution context (GraphQL or gRPC).
 * @param schema The Zod schema defining the contract.
 * @param input The raw input object (usually from a resolver or controller).
 * @returns The parsed and typed data.
 * @throws Standardized protocol error or generic Error.
 */
export const validateInput = async <T>(mode: ValidatorMode, schema: z.ZodSchema<T>, input: Record<string, any>): Promise<T> => {
  try {
    // WHY: parseAsync is used to support Zod refinements that might involve database lookups or async checks.
    return await schema.parseAsync(input);
  } catch (error) {
    // Only intercept validation errors specifically.
    if (error instanceof z.ZodError) {
      // Branch 1: GraphQL Gateway Context.
      if (mode === ValidatorMode.GraphQL) {
        // HOW: We use the 'BAD_USER_INPUT' code which Apollo understands to mean a client-side error.
        throwGraphQLError({
          message: 'Input validation failed',
          code: 'BAD_USER_INPUT',
          type: 'VALIDATION_ERROR',
          displayable: true,
          issues: error.issues, // WHY: Passing original Zod issues allows frontends to highlight specific fields.
        });
      }

      // Branch 2: gRPC Internal Context.
      if (mode === ValidatorMode.gRPC) {
        // HOW: We use 'INVALID_ARGUMENT' (Status 3) which is the canonical gRPC code for validation failure.
        throwGrpcError({
          message: 'Input validation failed',
          code: grpc.status.INVALID_ARGUMENT,
          customCode: 'BAD_USER_INPUT',
          type: 'VALIDATION_ERROR',
          displayable: true,
          issues: error.issues as any, // WHY: Type casting to 'any' here as throwGrpcError has its own internal mapping for issues.
        });
      }

      // Fallback for unknown modes or internal scripts.
      throw new Error(`Validation failed: ${error.message}`);
    }

    // Re-throw if the error was not a ZodError (e.g., a catastrophic runtime failure).
    throw error;
  }
};
