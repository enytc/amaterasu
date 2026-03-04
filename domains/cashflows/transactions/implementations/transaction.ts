// Application imports
import type { Context } from '@framework/interfaces/context';
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation';
import { PrismaClient, TransactionCurrency, TransactionPaymentMethod, TransactionStatus, TransactionType } from '@prisma/client';

//
//
// GetTransactions types
//
//

export type GetTransactionsRequest = {
  limit: number;
  offset: number;
};

export type TransactionResponse = {
  id: string;
  userId: string;
  amount: string;
  netAmount: string;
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
 * This class handles the business logic for the transaction domain.
 */
export class TransactionImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  /**
   * Constructor
   *
   * @param mode The implementation mode
   * @param context The context
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    // Get the database client from the context
    this.prisma = this.context.database!.getClient();
  }

  /**
   * Get transactions
   *
   * This method returns a list of transactions for the current user.
   *
   * @param params The pagination parameters
   * @returns The list of transactions
   */
  async getTransactions(params: GetTransactionsRequest): Promise<TransactionResponse[]> {
    // Log the request parameters
    this.context.logger.debug(params, 'Getting transactions');

    // Get the current user ID
    const userId = this.context.currentUser?.id;

    // If there is no user ID, return an empty array
    if (!userId) {
      return [];
    }

    // Find the transactions for the current user
    const transactions = await this.prisma.transactions.findMany({
      where: {
        userId,
      },
      take: params.limit,
      skip: params.offset,
      orderBy: {
        createdAt: 'desc',
      },
    });

    // Return the transactions
    return transactions.map((transaction) => ({
      ...transaction,
    }));
  }
}
