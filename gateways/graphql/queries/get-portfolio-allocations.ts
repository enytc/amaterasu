// Application imports
import { DataImplementation } from '@domains/portfolio/data/implementations/data'; // Portfolio data logic.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode.

/**
 * GetPortfolioAllocationsQueryResolver
 *
 * Exposes the portfolio asset allocations (e.g., BTC/ETH percentages) to the GraphQL API.
 *
 * HOW IT WORKS:
 * Acts as a thin gateway that instantiates the 'DataImplementation' and delegates the retrieval.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Separation of Concerns:** Business logic for computing allocations is centralized in the portfolio domain.
 */
export default class GetPortfolioAllocationsQueryResolver implements IQueryResolver {
  public readonly name = 'getPortfolioAllocations'; // HOW: Matches the field name in the Query type.
  public readonly useSchemas = []; // WHY: Direct data lookup, no Kafka registration required.

  resolve: IResolverParams = (_, __, contextValue) => {
    const context = contextValue!.context;
    const dataImplementation = new DataImplementation(ImplementationMode.GraphQL, context);

    return dataImplementation.getPortfolioAllocations();
  };
}
