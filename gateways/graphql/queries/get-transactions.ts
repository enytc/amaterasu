// Application imports
import { GetTransactionsRequest, TransactionImplementation } from '@domains/cashflows/transactions/implementations/transaction'; // Domain logic for transactions.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver contracts.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * GetTransactionsQueryResolver
 *
 * Retrieves a paginated list of user transactions (deposits, withdrawals, etc.).
 *
 * HOW IT WORKS:
 * Maps the GraphQL pagination arguments to the 'TransactionImplementation' domain logic.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Auditability:** Transactions are core financial events and must be retrieved through a vetted domain service.
 */
export default class GetTransactionsQueryResolver implements IQueryResolver {
  public readonly name = 'getTransactions'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: No Kafka registration needed for this query.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Logs the query for tracing.
   * 2. Delegates to TransactionImplementation.getTransactions() with pagination args.
   */
  resolve: IResolverParams = (_parent, args: GetTransactionsRequest, contextValue, _info) => {
    // WHY: Monitors high-frequency paginated requests for performance tuning.
    contextValue?.context.logger.debug('get transactions query executed');

    // HOW: Injects context to enable DB access.
    const transaction = new TransactionImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return transaction.getTransactions(args);
  };
}
