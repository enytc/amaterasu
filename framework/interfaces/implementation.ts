// Module imports
import * as grpc from '@grpc/grpc-js'; // Import the gRPC core library to access status codes and utility functions for RPC error handling.
import { GraphQLError } from 'graphql'; // Import the standard GraphQLError class to ensure type-safe error propagation within the GraphQL execution engine.

// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error'; // Import helper to consistently format and throw errors destined for the GraphQL gateway.
import { GrpcApplicationError, throwGrpcError } from '@framework/helpers/throw-grpc-error'; // Import custom gRPC error types and thrower to maintain structured error responses in cross-service communication.
import type { Context } from '@framework/interfaces/context'; // Import the Context type to enforce its use as the dependency injection container for all implementations.

/**
 * ImplementationMode Enum
 *
 * Defines the operational context of a Domain Implementation.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Transport Awareness:** Allows the same business logic to adapt its behavior (especially error handling) based on how it was invoked (API vs Worker).
 */
export enum ImplementationMode {
  GraphQL, // Synchronous request-response cycle from the public API gateway.
  gRPC, // Synchronous internal call between microservices.
  Consumer, // Asynchronous background processing triggered by message broker (Kafka) events.
}

/**
 * Abstract Base Class for Domain Implementations.
 *
 * The `Implementation` class is the foundational block for all business logic in the Amaterasu ecosystem.
 *
 * HOW IT WORKS:
 * 1. Every domain-specific implementation (e.g., `WalletImplementation`) extends this class.
 * 2. It requires a `mode` and a `Context` upon instantiation.
 * 3. CRITICAL: The constructor returns a `Proxy` that wraps every internal method call in a high-level try/catch block.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **AOP (Aspect Oriented Programming):** By using a Proxy, we inject cross-cutting concerns (like global error handling and logging) without cluttering the domain code.
 * 2. **Dry Principle:** Developers write pure business logic without the boilerplate of repetitive try/catch blocks for different transports.
 * 3. **Reliability:** Ensures that no unhandled exception ever crashes the process; they are always caught and translated into a valid transport-level response.
 */
export abstract class Implementation<T = Context> {
  // Protected properties to store the operational state and dependencies for the subclass.
  protected context: T;
  protected mode: ImplementationMode;

  /**
   * Initializes the Implementation with a validated context and transparent error handling.
   *
   * @param mode The operational mode (GraphQL, gRPC, or Consumer).
   * @param context The dependency injection container containing infrastructure clients.
   */
  constructor(mode: ImplementationMode, context: T | undefined) {
    // Validate that the context is present. Without a context, dependencies like the DB or Logger cannot be accessed.
    if (!context) {
      // If context is missing, throw a transport-specific error immediately.
      if (mode === ImplementationMode.GraphQL) {
        throwGraphQLError({
          message: 'Implementation context is missing',
          code: 'INTERNAL_SERVER_ERROR',
          type: 'SYSTEM_ERROR',
          displayable: false, // Security: Do not leak internal system failures to the end-user.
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

      // Fallback for non-transport modes.
      throw new Error('Implementation context is missing');
    }

    // Attach the validated context and mode to the instance.
    this.context = context;
    this.mode = mode;

    /**
     * --- TRANSPARENT ERROR WRAPPER (PROXY) ---
     * Returning a Proxy from the constructor is a powerful pattern to intercept all property access.
     *
     * WHY: This allows us to "wrap" every method call in a decorator-like fashion without using experimental TS decorators.
     */
    return new Proxy(this, {
      /**
       * Intercepts property access.
       * @param target The original implementation instance.
       * @param prop The name of the property or method being accessed.
       * @param receiver The proxy instance.
       */
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);

        // We only wrap public methods, excluding the constructor and private/internal methods (prefixed with _).
        if (typeof value === 'function' && typeof prop === 'string' && prop !== 'constructor' && !prop.startsWith('_')) {
          /**
           * Return a wrapper function that handles the execution and error catch.
           */
          return async (...args: any[]) => {
            try {
              /**
               * Execute the actual domain logic method.
               * Using `await` ensures we catch both synchronous throws and rejected promises.
               */
              return await value.apply(target, args);
            } catch (error) {
              /**
               * If an error occurs, delegate to the centralized `handleError` translator.
               * This method will convert the error into the correct format for the current `mode`.
               */
              return (target as any).handleError(error);
            }
          };
        }

        // Return the original property value if it's not a method we want to wrap.
        return value;
      },
    });
  }

  /**
   * Centralized Error Translator
   * Automatically branches error logic based on the implementation mode.
   *
   * HOW IT WORKS:
   * 1. Detects the current `mode`.
   * 2. Maps the raw error (which could be a Zod error, a Prisma error, or a custom one) into a transport-native error.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Encapsulation:** Subclasses don't need to know how to format errors for GraphQL vs gRPC.
   * 2. **No Double-Wrapping:** Checks if the error is already formatted to prevent recursive wrapping.
   *
   * @param error The raw error object caught by the Proxy.
   * @throws {GraphQLError | GrpcApplicationError | Error}
   */
  protected handleError(error: any): never {
    // 1. GraphQL Mode: Transform the error into an Apollo-compatible GraphQLError.
    if (this.mode === ImplementationMode.GraphQL) {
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

    // 2. gRPC Mode: Transform the error into a Google gRPC-compatible status error with metadata.
    if (this.mode === ImplementationMode.gRPC) {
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
    // WHY: In background consumers, we want the framework to catch the raw error for Kafka retries/DLQ processing.
    throw error;
  }
}
