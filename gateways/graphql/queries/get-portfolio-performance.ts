// Application imports
import { DataImplementation } from '@domains/portfolio/data/implementations/data'; // Portfolio data logic.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode.

/**
 * GetPortfolioPerformanceQueryResolver
 *
 * Exposes historical datasets (1w, 1m, 1y, etc.) to drive front-end performance charts.
 *
 * HOW IT WORKS:
 * Delegates chronologically grouped data retrieval to 'DataImplementation'.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Consistency:** Ensuring that the same data layer serves both current balance and historical performance.
 */
export default class GetPortfolioPerformanceQueryResolver implements IQueryResolver {
  public readonly name = 'getPortfolioPerformance'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: No cross-service messaging required for this read.

  resolve: IResolverParams = (_, __, contextValue) => {
    const context = contextValue!.context;
    const dataImplementation = new DataImplementation(ImplementationMode.GraphQL, context);

    return dataImplementation.getPortfolioPerformance();
  };
}
