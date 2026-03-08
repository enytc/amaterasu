// Application imports
import { Context } from '@framework/interfaces/context'; // Import the application context to provide access to shared dependencies (database, logger, etc.) within resolvers.

// Module imports
import { GraphQLResolveInfo as ResolveInfo } from 'graphql'; // Import the standard GraphQLResolveInfo type from the core library for type-safe resolver signatures.

// Re-export standard GraphQL type for convenience
// WHY: Centralizes the export to ensure all resolvers use the same version of the type metadata.
export type GraphQLResolveInfo = ResolveInfo;

/**
 * The context passed to every GraphQL resolver.
 *
 * HOW IT WORKS:
 * 1. The Apollo Server `context` function constructs this object for every incoming request.
 * 2. It wraps the base `Context` and adds HTTP/GraphQL specific headers like `token` and `idempotencyKey`.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Header Propagation:** Explicitly carrying the `token` and `idempotencyKey` allows resolvers to forward them to downstream Kafka or gRPC services.
 * 2. **Legacy Support:** The `user` field exists for backward compatibility, though `context.currentUser` is the modern preferred source of truth.
 * 3. **Type Safety:** Ensures that all resolvers have a predictable, structured environment for execution.
 */
export interface IResolverContext {
  /**
   * The core framework context (Logger, DB, Config).
   * WHY: Provides the primary tools needed for business logic execution.
   */
  readonly context: Context;

  /**
   * The raw JWS token from the Authorization header.
   * WHY: Useful for manual token inspection or delegation to external providers.
   */
  readonly token?: string;

  /**
   * Raw user payload (deprecated in favor of context.currentUser).
   * WHY: Maintained for compatibility with older implementations that haven't migrated to the formal `ICurrentUser` interface.
   */
  readonly user?: Record<string, any> | null;

  /**
   * The X-Idempotency-Key from the request headers.
   * WHY: Crucial for ensuring that non-idempotent mutations (like payments or creations) aren't executed multiple times on retry.
   */
  readonly idempotencyKey?: string;
}

/**
 * Standard signature for a GraphQL resolver function.
 * WHY: Defines the strict (parent, args, context, info) structure required by the GraphQL execution engine.
 */
export type IResolverParams = (parent: any, args: any, contextValue: IResolverContext | undefined, info: any) => any | Promise<any>;

// Helper type to extract parameters for internal mapping logic.
type Params = Parameters<IResolverParams>;

/**
 * Signature for a GraphQL Subscription iterator function.
 * WHY: Ensures that subscription handlers return the correct asynchronous iterator type for real-time streaming.
 */
export type IResolverSubscriptionParams = (...args: Params) => AsyncIterator<any> | Promise<AsyncIterator<any>>;

/**
 * Interface for a custom Scalar or Type resolver.
 *
 * HOW IT WORKS:
 * 1. Implementing classes register themselves with the `GraphQLServer`.
 * 2. The `resolve` method returns a map of field resolvers for that specific type.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** Groups all logic for a complex type (like a Custom Scalar or Union) into a single, testable class.
 */
export interface IResolver {
  /**
   * The name of the Type/Scalar in the schema.
   * WHY: Used to bind the implementation to the correct SDL definition.
   */
  readonly name: string;

  /**
   * Returns the resolver map.
   * WHY: Allows the class to dynamically generate field resolution logic.
   */
  resolve(): Promise<any>;
}

/**
 * Interface for a Query Resolver class.
 *
 * HOW IT WORKS:
 * 1. Each class represents a single top-level field in the `Query` type.
 * 2. The framework automatically binds the `resolve` method to the schema on startup.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **High Granularity:** Prevents "monolithic resolver files" by splitting every query into its own file/class.
 * 2. **Dependency Tracking:** The `useSchemas` list allows the framework to pre-register Kafka contracts if the query emits events.
 */
export interface IQueryResolver {
  /**
   * The field name in the Query type.
   * WHY: Maps the class directly to a schema operation.
   */
  readonly name: string;

  /**
   * Kafka schemas required by this resolver (if any).
   * WHY: Optimization: Ensures schemas are ready in the Registry even for read operations that might trigger side-effect events.
   */
  readonly useSchemas: Array<string>;

  /**
   * The actual business logic handler.
   * WHY: Standardizes how data is fetched and returned to the GraphQL engine.
   */
  resolve: IResolverParams;
}

/**
 * Interface for a Mutation Resolver class.
 *
 * HOW IT WORKS:
 * 1. Similar to Query resolvers but specialized for write operations.
 * 2. Often utilizes `useSchemas` as mutations frequently publish events to Kafka.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Separation of Concerns:** Clearly distinguishes between side-effect-free reads and state-changing writes.
 */
export interface IMutationResolver {
  /**
   * The field name in the Mutation type.
   * WHY: Maps the class to a schema modification operation.
   */
  readonly name: string;

  /**
   * Kafka schemas required by this resolver (e.g., for emitting events).
   * WHY: Essential for event-driven architectures where mutations trigger downstream processing.
   */
  readonly useSchemas: Array<string>;

  /**
   * The actual business logic handler.
   * WHY: Orchestrates the state change and returns the resulting object.
   */
  resolve: IResolverParams;
}

/**
 * Interface for Subscription Filtering logic.
 *
 * HOW IT WORKS:
 * 1. The `filter` method is called for every event emitted by the PubSub.
 * 2. If it returns false, the event is silently dropped for that specific subscriber.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security:** Essential for multi-tenant or user-specific data, ensuring data leakage is prevented at the edge.
 * 2. **Scalability:** Offloads simple filtering logic from the database to the application layer.
 */
export interface IFilter {
  /**
   * The AsyncIterator generator (PubSub.asyncIterator).
   * WHY: Provides the stream of events for the filtering logic to process.
   */
  iterator: IResolverSubscriptionParams;

  /**
   * Predicate function to determine visibility.
   * WHY: Allows for fine-grained control over which users see which events based on their context/variables.
   * @param payload The event payload from PubSub.
   * @param variables The arguments passed to the subscription by the client.
   * @returns True to send the event to the client, false to drop it.
   */
  filter(payload: Record<string, any> | undefined, variables: Record<string, any> | undefined): boolean;
}

/**
 * Interface for a Subscription Resolver class.
 *
 * HOW IT WORKS:
 * 1. Encapsulates the real-time event logic and its associated filters.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Unified Pattern:** Follows the same "one-file-per-operation" rule as Queries and Mutations.
 */
export interface ISubscriptionResolver {
  /**
   * The field name in the Subscription type.
   * WHY: Binds the class to a real-time schema field.
   */
  readonly name: string;

  /**
   * Returns the combined iterator and filter logic.
   * WHY: Allows the framework to initialize the subscription with proper authorization and filtering.
   */
  useFilter(): IFilter;
}
