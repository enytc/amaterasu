// Application imports
import { BalanceImplementation } from '@domains/cashflows/balance/implementations/balance'; // Domain logic for balance.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode for domain logic.

/**
 * GetAccountBalanceQueryResolver
 *
 * Exposes the account balance information to the GraphQL API.
 *
 * HOW IT WORKS:
 * Acts as a thin gateway that instantiates the 'BalanceImplementation' and delegates the retrieval.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Consistency:** Ensuring that balance logic is centralized in the domain layer, not the API layer.
 */
export default class GetAccountBalanceQueryResolver implements IQueryResolver {
  public readonly name = 'getAccountBalance'; // HOW: Matches the schema field.
  public readonly useSchemas = []; // WHY: Synchronous lookup, no Kafka registration needed.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Extracts the universal context from the GraphQL wrapper.
   * 2. Delegates to BalanceImplementation.getAccountBalance().
   */
  resolve: IResolverParams = (_, __, contextValue) => {
    const context = contextValue!.context; // WHY: Access to DB and Logger.

    // HOW: Domain injection via constructor.
    const balanceImplementation = new BalanceImplementation(ImplementationMode.GraphQL, context);

    return balanceImplementation.getAccountBalance();
  };
}
