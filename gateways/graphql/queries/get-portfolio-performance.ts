// Application imports
import { DataImplementation } from '@domains/portfolio/data/implementations/data'; // Portfolio data logic.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode.

/**
 * GetPortfolioPerformanceQueryResolver Class
 *
 * Exposes the historical portfolio performance datasets to the GraphQL API.
 */
export default class GetPortfolioPerformanceQueryResolver implements IQueryResolver {
  public readonly name = 'getPortfolioPerformance';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_, __, contextValue) => {
    const context = contextValue!.context;
    const dataImplementation = new DataImplementation(ImplementationMode.GraphQL, context);

    return dataImplementation.getPortfolioPerformance();
  };
}
