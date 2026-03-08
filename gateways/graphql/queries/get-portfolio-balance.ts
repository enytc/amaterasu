// Application imports
import { DataImplementation } from '@domains/portfolio/data/implementations/data'; // Portfolio data logic.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode.

/**
 * GetPortfolioBalanceQueryResolver
 *
 * Exposes critical portfolio balance metrics (current balance, monthly performance).
 *
 * HOW IT WORKS:
 * Injects context into 'DataImplementation' and triggers the balance retrieval.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Modularity:** Using the same 'DataImplementation' for multiple queries ensures consistent context for related data lookups.
 */
export default class GetPortfolioBalanceQueryResolver implements IQueryResolver {
  public readonly name = 'getPortfolioBalance'; // HOW: Matches the schema field.
  public readonly useSchemas = []; // WHY: Synchronous read operation.

  resolve: IResolverParams = (_, __, contextValue) => {
    const context = contextValue!.context;
    const dataImplementation = new DataImplementation(ImplementationMode.GraphQL, context);

    return dataImplementation.getPortfolioBalance();
  };
}
