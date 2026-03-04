// Application imports
import { Context } from '@framework/interfaces/context'; // Context containing the database client.

// Module imports
import DataLoader from 'dataloader'; // Core library for batching and caching.

/**
 * Factory for creating a generic Prisma DataLoader.
 *
 * HOW IT WORKS:
 * This helper abstracts the creation of a DataLoader for any Prisma model.
 * It accepts the model name and the key to batch by (defaulting to 'id').
 * The loader's batch function performs a single database query using the `IN` operator
 * to fetch all requested records at once. It then re-orders the results to match
 * the order of the requested keys, which is a requirement of the DataLoader contract.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Performance (N+1 Problem):** In GraphQL, resolving fields that require DB lookups
 *    often leads to the N+1 problem (1 query for the parent, N queries for children).
 *    DataLoader solves this by coalescing individual loads into a single batch query.
 * 2. **Generic Abstraction:** Instead of writing a new DataLoader for every model
 *    (UserLoader, AccountLoader, etc.), this factory uses dynamic property access
 *    (`prisma[modelName]`) to serve any model. This reduces boilerplate significantly.
 * 3. **Type Safety:** It uses generics `<T>` to ensure the returned data matches the expected
 *    Prisma model type, maintaining type safety in resolvers.
 *
 * @template T - The Prisma model type (e.g. User, Account).
 * @param context - The application context containing the Prisma client.
 * @param modelName - The name of the model on the Prisma client (e.g., 'user', 'post').
 * @param keyName - The database column to filter by. Defaults to 'id'.
 * @returns A fully configured DataLoader instance.
 */
export const createPrismaLoader = <T>(context: Context, modelName: string, keyName: string = 'id') => {
  return new DataLoader<string, T | null>(async (keys) => {
    const prisma = context.database?.getClient();

    if (!prisma) {
      throw new Error('Database client not initialized');
    }

    // Dynamic model access: prisma['user'].findMany(...)
    // Uses the 'in' operator for efficient batch retrieval.
    const records = (await (prisma as any)[modelName].findMany({
      where: {
        [keyName]: {
          in: keys,
        },
      },
    })) as T[];

    // Map records by their key for O(1) lookup during re-ordering.
    // This is crucial because SQL databases do not guarantee that the order of results
    // matches the order of the 'IN' clause.
    const recordMap = new Map(records.map((record: any) => [record[keyName], record]));

    // Re-map results to the original array of keys.
    // If a key wasn't found, we return null for that specific slot.
    return keys.map((key) => recordMap.get(key) || null);
  });
};
