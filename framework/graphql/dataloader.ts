// Application imports
import { Context } from '@framework/interfaces/context'; // Type definition for the application context to access the database client.

// Module imports
import DataLoader from 'dataloader'; // Industry-standard library for coalescing and caching database requests in GraphQL.

/**
 * createPrismaLoader
 *
 * Factory function for generating a generic, model-agnostic Prisma DataLoader.
 *
 * HOW IT WORKS:
 * 1. Takes the Prisma model name and lookup key (e.g., 'id') as parameters.
 * 2. Intercepts multiple individual 'load()' calls occurring within a single tick of the event loop.
 * 3. Batch queries the database using Prisma's 'findMany' with an 'in' filter on the collected keys.
 * 4. Re-orders the resulting records to match the exact input order using a Map for O(1) correlation.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **N+1 Avoidance:** In hierarchical GraphQL queries, resolving relations often triggers one query per row. DataLoader flattens this into 1 query, drastically reducing DB load.
 * 2. **Generic Factory:** Rather than writing 50 separate loaders, this generic factory uses dynamic property access on the Prisma client to support any model.
 * 3. **Consistency:** DataLoader requires the returned array to have the same length and order as the input keys; the Map-based re-ordering ensures this contract is always met even if DB result order is non-deterministic.
 * 4. **Caching:** Automatic per-request caching prevents fetching the same record multiple times during a single GraphQL execution.
 *
 * @template T - The Prisma model type definition (e.g., User, Transaction).
 * @param context - The application context containing the initialized Prisma client.
 * @param modelName - The property name of the model on the Prisma client (e.g., 'user', 'account').
 * @param keyName - The database unique identifier to batch by. Defaults to 'id'.
 * @returns A strictly-typed DataLoader instance prepared for batching.
 */
export const createPrismaLoader = <T>(context: Context, modelName: string, keyName: string = 'id'): DataLoader<string, T | null> => {
  // WHY: We return a new DataLoader instance which encapsulates the batching logic.
  return new DataLoader<string, T | null>(async (keys: readonly string[]) => {
    // Extract the Prisma client from the context.
    const prisma = context.database?.getClient();

    // Guard: Ensure database is actually ready before proceeding.
    if (!prisma) {
      throw new Error('Database client not initialized');
    }

    /**
     * Batch Database Operation
     *
     * HOW: We use dynamic indexing to access the model (e.g., prisma['user']) and trigger a 'findMany'.
     * WHY: The 'in' operator is highly optimized by PostgreSQL/CockroachDB for multi-key retrieval.
     */
    const records = (await (prisma as any)[modelName].findMany({
      where: {
        [keyName]: {
          in: keys, // Efficiently fetch all rows corresponding to the collected keys.
        },
      },
    })) as T[];

    /**
     * Re-ordering Logic (Correlation)
     *
     * HOW: We map the records into a Map object with the keyName as the index, converted to String to prevent type mismatch (Int vs String ID).
     * WHY: SQL result order is not guaranteed; we must manually align results with the input 'keys' array to satisfy the DataLoader contract.
     */
    const recordMap = new Map(records.map((record: any) => [String(record[keyName]), record]));

    /**
     * Final Mapping
     *
     * WHY: Every key in the input array MUST have a corresponding entry (or null) in the output array.
     */
    return keys.map((key) => recordMap.get(String(key)) || null);
  });
};
