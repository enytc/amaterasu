// Module imports
import * as grpc from '@grpc/grpc-js';
import { GraphQLError } from 'graphql';

// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error';
import { GrpcApplicationError, throwGrpcError } from '@framework/helpers/throw-grpc-error';
import type { Context } from '@framework/interfaces/context';

/**
 * Modes of operation for a Domain Implementation.
 * - GraphQL: Synchronous requests from the API gateway.
 * - gRPC: Synchronous cross-service requests.
 * - Consumer: Asynchronous background tasks triggered by Kafka events.
 */
export enum ImplementationMode {
  GraphQL,
  gRPC,
  Consumer,
}

/**
 * Abstract Base Class for Domain Implementations.
 *
 * HOW IT WORKS:
 * This class serves as the foundation for all business logic containers (Implementations).
 * It enforces that a valid execution Context is provided upon instantiation, ensuring
 * that all dependencies (database, logger, i18n, etc.) are available.
 *
 * MISSION CRITICAL: AUTOMATED ERROR CATCHING
 * The constructor returns a Proxy of the instance. This Proxy intercepts all method calls
 * and wraps them in a global try/catch block. This block uses the instance's `mode`
 * to automatically translate unhandled exceptions into the correct transport-level
 * error format (GraphQLError or GrpcApplicationError).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Zero Boilerplate:** Developers don't need to manually wrap every method in try/catch.
 * 2. **Transport Agnostic:** The same logic can be used for GraphQL and gRPC, with errors
 *    automatically adapting to the entry point.
 * 3. **Consistency:** Guaranteed standardized error responses across the entire ecosystem.
 */
export abstract class Implementation<T = Context> {
  protected context: T;
  protected mode: ImplementationMode;

  /**
   * Initializes the Implementation with a validated context and transparent error handling.
   * @param mode The mode the implementation is running in (e.g., GraphQL).
   * @param context The dependency injection container.
   */
  constructor(mode: ImplementationMode, context: T | undefined) {
    if (!context) {
      if (mode === ImplementationMode.GraphQL) {
        throwGraphQLError({
          message: 'Implementation context is missing',
          code: 'INTERNAL_SERVER_ERROR',
          type: 'SYSTEM_ERROR',
          displayable: false, // Internal error, do not show to users.
        });
      }

      if (mode === ImplementationMode.gRPC) {
        throwGrpcError({
          message: 'Implementation context is missing',
          code: grpc.status.INTERNAL,
          customCode: 'INTERNAL_SERVER_ERROR',
          type: 'SYSTEM_ERROR',
          displayable: false,
        });
      }

      throw new Error('Implementation context is missing');
    }

    this.context = context;
    this.mode = mode;

    /**
     * --- TRANSPARENT ERROR WRAPPER ---
     * We return a Proxy of 'this' to intercept all method calls.
     * This allows us to unify error handling at the framework layer without
     * polluting domain logic with boilerplate try/catch blocks.
     */
    return new Proxy(this, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);

        // We only wrap methods, excluding the constructor and private/internal methods.
        if (typeof value === 'function' && typeof prop === 'string' && prop !== 'constructor' && !prop.startsWith('_')) {
          return async (...args: any[]) => {
            try {
              /**
               * Execute the actual business logic.
               * We use await to catch both sync and async exceptions.
               */
              return await value.apply(target, args);
            } catch (error) {
              /**
               * Delegate to the centralized error handler.
               * Cast to any to access the protected handleError method.
               */
              return (target as any).handleError(error);
            }
          };
        }

        return value;
      },
    });
  }

  /**
   * Centralized Error Translator
   * Automatically branches error logic based on the implementation mode.
   *
   * @param error The raw error caught by the Proxy.
   * @throws {GraphQLError | GrpcApplicationError | Error}
   */
  protected handleError(error: any): never {
    // 1. GraphQL Mode: Throw native Apollo errors.
    if (this.mode === ImplementationMode.GraphQL) {
      // Avoid double wrapping if already a GraphQLError.
      if (error instanceof GraphQLError) {
        throw error;
      }

      throwGraphQLError({
        message: error.message || 'Internal Server Error',
        code: error.code || 'INTERNAL_SERVER_ERROR',
        type: error.type || 'SYSTEM_ERROR',
        displayable: error.displayable || false,
        issues: error.issues,
      });
    }

    // 2. gRPC Mode: Throw native gRPC errors with metadata.
    if (this.mode === ImplementationMode.gRPC) {
      // Avoid double wrapping if already a GrpcApplicationError.
      if (error instanceof GrpcApplicationError) {
        throw error;
      }

      throwGrpcError({
        message: error.message || 'Internal Server Error',
        code: error.code || grpc.status.INTERNAL,
        customCode: error.customCode || 'INTERNAL_SERVER_ERROR',
        type: error.type || 'SYSTEM_ERROR',
        displayable: error.displayable || false,
        issues: error.issues,
      });
    }

    // 3. Consumer/Other Modes: Re-throw the original error.
    throw error;
  }
}
