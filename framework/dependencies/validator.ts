// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error'; // Helper to format GraphQL errors.
import { throwGrpcError } from '@framework/helpers/throw-grpc-error'; // Helper to format gRPC errors.

// Module imports
import * as grpc from '@grpc/grpc-js'; // gRPC library.
import * as z from 'zod'; // Zod validation library.

/**
 * Modes for validation error handling.
 * Currently supports GraphQL, but can be extended for REST or RPC.
 */
export enum ValidatorMode {
  GraphQL,
  gRPC,
}

/**
 * Validates input against a Zod schema.
 * Handles error formatting specific to the execution context (e.g., GraphQL).
 *
 * @param mode The validation mode (e.g., ValidatorMode.GraphQL).
 * @param schema The Zod schema to validate against.
 * @param input The input object to validate.
 * @returns The parsed and typed data.
 * @throws GraphQLError or Error if validation fails.
 */
export const validateInput = async <T>(mode: ValidatorMode, schema: z.ZodSchema<T>, input: Record<string, any>): Promise<T> => {
  try {
    // Parse async to support async refinements in Zod schemas
    return await schema.parseAsync(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      if (mode === ValidatorMode.GraphQL) {
        // Format the Zod issues into a structured GraphQL error extension
        throwGraphQLError({
          message: 'Input validation failed',
          code: 'BAD_USER_INPUT',
          type: 'VALIDATION_ERROR',
          displayable: true, // Allow clients to see this error
          issues: error.issues, // Pass detailed validation issues
        });
      }

      if (mode === ValidatorMode.gRPC) {
        // Format the Zod issues into a structured gRPC error metadata
        throwGrpcError({
          message: 'Input validation failed',
          code: grpc.status.INVALID_ARGUMENT,
          customCode: 'BAD_USER_INPUT',
          type: 'VALIDATION_ERROR',
          displayable: true,
          issues: error.issues as any,
        });
      }

      // Default error for non-GraphQL contexts (e.g., internal services)
      throw new Error(`Validation failed: ${error.message}`);
    }

    // Re-throw unexpected errors
    throw error;
  }
};
