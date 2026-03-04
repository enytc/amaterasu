// Application imports
import { createPrismaLoader } from '@framework/graphql/dataloader';
import { Context } from '@framework/interfaces/context';

// Module imports
import DataLoader from 'dataloader';

/**
 * Interface for all application DataLoaders.
 */
export interface IDataLoaders {
  user: DataLoader<string, any>;
  // Add other models here as needed
}

/**
 * Initializes all DataLoaders for a new request.
 *
 * @param context - The request-specific context.
 * @returns An object containing all DataLoaders.
 */
export const createDataLoaders = (context: Context): IDataLoaders => {
  return {
    user: createPrismaLoader(context, 'user'),
  };
};
