// Application imports
import type { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base implementation patterns.
import { PrismaClient, TransactionCurrency, TransactionPaymentMethod, TransactionStatus, TransactionType } from '@prisma/client'; // WHY: Database types for strict financial tracking.

//
//
// GetTransactions types
//
//

/**
 * GetTransactionsRequest
 * WHY: Defines the pagination boundaries for history retrieval to prevent memory exhaustion.
 */
export type GetTransactionsRequest = {
  limit: number; // WHY: Caps the result set size.
  offset: number; // WHY: Enables windowed navigation through the ledger.
};

/**
 * TransactionResponse
 * WHY: Canonical representation of a financial movement for UI consumption.
 */
export type TransactionResponse = {
  id: string;
  userId: string;
  amount: string; // WHY: Strings are used for numerical fields to maintain decimal precision across JSON.
  netAmount: string; // WHY: Final amount after fees.
  exchangeRateQuote: string;
  exchangeRateQuoteCurrency: TransactionCurrency;
  exchangeRateAmount: string;
  exchangeRateAmountCurrency: TransactionCurrency;
  fees: string;
  paymentMethod: TransactionPaymentMethod;
  type: TransactionType;
  status: TransactionStatus;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * TransactionImplementation
 *
 * Handles the retrieval and grouping of historical financial movements.
 *
 * HOW IT WORKS:
 * Extends the 'Implementation' base to provide a read-only gateway to the transactions ledger.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Auditability:** Centralizing history retrieval ensures that reporting constraints (sorting, filtering) are applied uniformly.
 */
export class TransactionImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  /**
   * constructor
   * HOW: Injects the Context and extracts the Prisma client for database access.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  /**
   * getTransactions
   *
   * Lists historical financial movements for the authenticated user.
   *
   * HOW IT WORKS:
   * 1. Extracts 'userId' from the security context.
   * 2. Queries the 'transactions' table with strict ownership scoping.
   * 3. Applies pagination (limit/offset) and sorts by 'createdAt' descending for a "newest first" UX.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Security Scoping:** Filtering by 'userId' at the database level is a critical defense against IDOR (Insecure Direct Object Reference).
   * **Performance:** Pagination prevents the system from attempting to load thousands of records into memory at once.
   */
  async getTransactions(params: GetTransactionsRequest): Promise<TransactionResponse[]> {
    const userId = this.context.currentUser?.id;

    if (!userId) {
      // WHY: Returns an empty list for unauthenticated requests to maintain safety.
      this.context.logger.warn('Attempted to retrieve transaction history without an authenticated session, returning empty set.');
      return [];
    }

    this.context.logger.info({ userId, limit: params.limit, offset: params.offset }, 'Initiating user transaction history retrieval...');

    const transactions = await this.prisma.transactions.findMany({
      where: {
        userId,
      },
      take: params.limit,
      skip: params.offset,
      orderBy: {
        createdAt: 'desc', // HOW: Ensures the most recent transactions are shown first.
      },
    });

    this.context.logger.info({ userId, retrievedCount: transactions.length }, 'User transaction history successfully retrieved from database');

    return transactions.map((transaction) => ({
      ...transaction,
    }));
  }
}
