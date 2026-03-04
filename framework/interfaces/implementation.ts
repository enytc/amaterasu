// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error';
import { throwGrpcError } from '@framework/helpers/throw-grpc-error';
import type { Context } from '@framework/interfaces/context';

// Module imports
import * as grpc from '@grpc/grpc-js';

/**
 * Modes of operation for a Domain Implementation.
 * - GraphQL: Synchronous requests from the API gateway.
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
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Context Safety:** Prevents runtime null pointer exceptions by validating the
 *    dependency injection container at the entry point of the business logic.
 * 2. **Standardization:** Enforces a consistent pattern across different execution
 *    layers (GraphQL Resolvers and Kafka Consumers).
 * 3. **Separation of Concerns:** Decouples business rules from transport-specific logic
 *    (like parsing GraphQL arguments or Kafka message headers).
 */
export abstract class Implementation<T = Context> {
  protected context: T;

  /**
   * Initializes the Implementation with a validated context.
   * @param mode The mode the implementation is running in (e.g., GraphQL).
   * @param context The dependency injection container.
   * @throws GraphQLError (System Error) if context is missing in GraphQL mode.
   * @throws Error if context is missing in other modes.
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

      if (mode === ImplementationMode.Consumer) {
        throw new Error('Implementation context is missing');
      }

      throw new Error('Cannot run implementation without context!');
    }

    this.context = context;
  }
}
