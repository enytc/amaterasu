// Application imports
import { DataImplementation } from '@domains/portfolio/data/implementations/data'; // Portfolio data logic.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode.

/**
 * GetTotalInvestedQueryResolver Class
 *
 * Exposes the total invested amount to the GraphQL API.
 */
export default class GetTotalInvestedQueryResolver implements IQueryResolver {
  public readonly name = 'getTotalInvested';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_, __, contextValue) => {
    const context = contextValue!.context;
    const dataImplementation = new DataImplementation(ImplementationMode.GraphQL, context);

    return dataImplementation.getTotalInvested();
  };
}
