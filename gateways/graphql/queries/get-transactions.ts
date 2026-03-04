// Application imports
import { GetTransactionsRequest, TransactionImplementation } from '@domains/cashflows/transactions/implementations/transaction';
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

/**
 * GetTransactionsQueryResolver
 *
 * This class handles the GraphQL query for getting transactions.
 */
export default class GetTransactionsQueryResolver implements IQueryResolver {
  public readonly name = 'getTransactions';
  public readonly useSchemas = [];

  /**
   * Resolve
   *
   * @param _parent The parent object
   * @param args The query arguments
   * @param contextValue The context value
   * @param _info The query info
   * @returns The query result
   */
  resolve: IResolverParams = (_parent, args: GetTransactionsRequest, contextValue, _info) => {
    // Log the query execution
    contextValue?.context.logger.debug('get transactions query executed');

    // Instantiate the transaction implementation
    const transaction = new TransactionImplementation(ImplementationMode.GraphQL, contextValue?.context);

    // Return the result of the getTransactions method
    return transaction.getTransactions(args);
  };
}
