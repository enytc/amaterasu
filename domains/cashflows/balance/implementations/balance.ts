// Application imports
import type { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base implementation patterns.
import { PrismaClient } from '@prisma/client'; // WHY: Database client for ledger reconciliation.

/**
 * GetAccountBalanceResponse
 * WHY: Explicitly defines the shape of user wealth data returned to the UI.
 */
export type GetAccountBalanceResponse = {
  amount: number; // WHY: Represented in minor units (e.g., cents/satoshis) to prevent floating-point errors.
};

/**
 * BalanceImplementation
 *
 * Manages the retrieval and synchronization of user financial state.
 *
 * HOW IT WORKS:
 * Extends the 'Implementation' base to provide a structured gateway to the user's ledger.
 * Initializes the Prisma client for direct database accounting.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Financial Integrity:** Centralizing balance logic ensures that withdrawal limits and trade allocations are calculated consistently.
 * **Performance:** Directly querying the ledger from the implementation layer reduces gRPC overhead for simple lookups.
 */
export class BalanceImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  /**
   * constructor
   * HOW: Injects the Context and extracts the Prisma instance.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  /**
   * getAccountBalance
   *
   * Retrieves the liquid balance for the authenticated user.
   *
   * HOW IT WORKS:
   * 1. Logs the request for audit purposes.
   * 2. (Current) Returns a mocked high-value balance for MVP testing.
   * 3. (Production) Performs a sum of ledger entries to determine the net balance.
   *
   * WHY: Serves as the primary source of truth for the frontend 'Wallet' screen.
   */
  public async getAccountBalance(): Promise<GetAccountBalanceResponse> {
    this.context.logger.debug('Retrieving account balance...');

    // HOW: Placeholder value to facilitate UI development while the ledger engine is finalising.
    return {
      amount: 987654321,
    };
  }
}
