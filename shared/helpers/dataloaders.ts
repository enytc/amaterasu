// Application imports
import { createPrismaLoader } from '@framework/graphql/dataloader'; // Factory for generating loader instances backed by Prisma.
import { Context } from '@framework/interfaces/context'; // Universal execution context.

// Module imports
import { Users } from '@prisma/client'; // Import the Users model for strict type-safe loading.
import DataLoader from 'dataloader'; // Core library for request-scoped batching and caching.

/**
 * IDataLoaders
 *
 * Registry of all available DataLoaders for the GraphQL layer.
 *
 * WHY:
 * Centralizing loaders ensures that they can be easily injected into the context
 * and reused across resolvers to prevent N+1 query performance degradation.
 */
export interface IDataLoaders {
  /**
   * Loader for the 'Users' model.
   * HOW: Batches multiple user ID lookups into a single SQL 'IN' clause.
   * WHY: Prevents N+1 queries when fetching related user data in GraphQL resolvers.
   */
  user: DataLoader<string, Users | null>;
}

/**
 * createDataLoaders
 *
 * Factory function to instantiate fresh loaders for every incoming request.
 *
 * HOW IT WORKS:
 * 1. Takes the request context as an argument.
 * 2. Uses 'createPrismaLoader' to map specific models to their batching logic.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * Loaders MUST be request-specific to prevent cross-user data leakage through the internal cache.
 */
export const createDataLoaders = (context: Context): IDataLoaders => {
  return {
    /**
     * user
     * WHY: Provides a performant way to fetch users by their primary key.
     */
    user: createPrismaLoader(context, 'user'),
  };
};
