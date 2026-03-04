// Application imports
import { Context } from '@framework/interfaces/context';

// Module imports
import { GraphQLResolveInfo as ResolveInfo } from 'graphql';

// Re-export standard GraphQL type for convenience
export type GraphQLResolveInfo = ResolveInfo;

/**
 * The context passed to every GraphQL resolver.
 * Extends the framework's base Context with GraphQL-specific auth data.
 */
export interface IResolverContext {
  readonly context: Context;
  readonly token?: string; // The JWS token from the Authorization header.
  readonly user?: Record<string, any> | null; // Raw user payload (deprecated in favor of context.currentUser).
  readonly idempotencyKey?: string; // The X-Idempotency-Key from the headers.
}

/**
 * Standard signature for a GraphQL resolver function.
 * (parent, args, context, info) => result
 */
export type IResolverParams = (parent: any, args: any, contextValue: IResolverContext | undefined, info: any) => any | Promise<any>;

// Helper type to extract parameters
type Params = Parameters<IResolverParams>;

/**
 * Signature for a GraphQL Subscription iterator function.
 */
export type IResolverSubscriptionParams = (...args: Params) => AsyncIterator<any> | Promise<AsyncIterator<any>>;

/**
 * Interface for a custom Scalar or Type resolver.
 */
export interface IResolver {
  readonly name: string; // The name of the Type/Scalar in the schema.
  resolve(): Promise<any>; // Returns the resolver map.
}

/**
 * Interface for a Query Resolver class.
 * Implementing classes encapsulate the logic for a specific Query field.
 */
export interface IQueryResolver {
  readonly name: string; // The field name in the Query type.
  readonly useSchemas: Array<string>; // Kafka schemas required by this resolver (if any).
  resolve: IResolverParams; // The resolver function.
}

/**
 * Interface for a Mutation Resolver class.
 * Implementing classes encapsulate the logic for a specific Mutation field.
 */
export interface IMutationResolver {
  readonly name: string; // The field name in the Mutation type.
  readonly useSchemas: Array<string>; // Kafka schemas required by this resolver (e.g., for emitting events).
  resolve: IResolverParams; // The resolver function.
}

/**
 * Interface for Subscription Filtering logic.
 * Allows filtering events before they reach the client (e.g., ensuring a user only sees their own updates).
 */
export interface IFilter {
  iterator: IResolverSubscriptionParams; // The AsyncIterator generator (PubSub.asyncIterator).
  /**
   * Predicate function.
   * @param payload The event payload.
   * @param variables The arguments passed to the subscription.
   * @returns True to send the event to the client, false to drop it.
   */
  filter(payload: Record<string, any> | undefined, variables: Record<string, any> | undefined): boolean;
}

/**
 * Interface for a Subscription Resolver class.
 */
export interface ISubscriptionResolver {
  readonly name: string; // The field name in the Subscription type.
  useFilter(): IFilter; // Returns the iterator and filter logic.
}
