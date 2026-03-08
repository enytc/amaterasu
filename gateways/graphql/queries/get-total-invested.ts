// Application imports
import { DataImplementation } from '@domains/portfolio/data/implementations/data'; // Portfolio data logic.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode.

/**
 * GetTotalInvestedQueryResolver
 *
 * Retrieves the total cumulative amount the user has invested in the platform.
 *
 * HOW IT WORKS:
 * Leverages the 'DataImplementation' to aggregate investment data.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Centralization:** Portfolio-wide statistics are handled by a single domain implementation.
 */
export default class GetTotalInvestedQueryResolver implements IQueryResolver {
  public readonly name = 'getTotalInvested'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: No Kafka schemas needed for synchronous reads.

  resolve: IResolverParams = (_, __, contextValue) => {
    const context = contextValue!.context;
    const dataImplementation = new DataImplementation(ImplementationMode.GraphQL, context);

    return dataImplementation.getTotalInvested();
  };
}
