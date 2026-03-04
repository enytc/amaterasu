// Application imports
import { BalanceImplementation } from '@domains/cashflows/balance/implementations/balance'; // Domain logic for balance.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interfaces.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode for domain logic.

/**
 * GetAccountBalanceQueryResolver Class
 *
 * Exposes the account balance information to the GraphQL API.
 * This resolver acts as a thin wrapper that delegates the core logic to the Balance domain implementation.
 */
export default class GetAccountBalanceQueryResolver implements IQueryResolver {
  /**
   * The field name in the Query type.
   */
  public readonly name = 'getAccountBalance';

  /**
   * Kafka schemas used by this query (none required).
   */
  public readonly useSchemas = [];

  /**
   * Resolver execution logic.
   *
   * @param _ Unused parent object.
   * @param __ Unused arguments.
   * @param contextValue GraphQL execution context.
   * @returns A promise resolving to the balance object.
   */
  resolve: IResolverParams = (_, __, contextValue) => {
    // Extract the application context from the GraphQL wrapper.
    const context = contextValue!.context;

    /**
     * Instantiate the Balance domain implementation.
     * We pass the GraphQL mode and the current context for dependency injection.
     */
    const balanceImplementation = new BalanceImplementation(ImplementationMode.GraphQL, context);

    /**
     * Delegate the balance retrieval to the domain logic.
     * The implementation handles database queries and potential external service calls.
     */
    return balanceImplementation.getAccountBalance();
  };
}
