import type { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base implementation patterns.

// Module imports
import { PrismaClient, StrategyType, Vaults, VaultStrategyType } from '@prisma/client'; // WHY: Database types for strict portfolio state transitions.
import { DateTime } from 'luxon'; // WHY: Industry-standard date utility for precise investment unlock calculations.

/**
 * VaultCreationResponse
 * WHY: Canonical response for asynchronous vault initialization.
 */
export type VaultCreationResponse = {
  id: string; // WHY: UUID of the new vault for frontend tracking.
  success: boolean;
};

/**
 * VaultImplementation Class
 *
 * Encapsulates the business logic for the vaults domain.
 * This implementation acts as a gateway, validating requests and offloading
 * the actual infrastructure-heavy operations to async workers via Kafka.
 */
export class VaultImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  /**
   * constructor
   *
   * HOW IT WORKS:
   * Injects the application context and extracts the Prisma client for database access.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  /**
   * createVault
   *
   * Initializes a new investment vehicle for the user.
   *
   * HOW IT WORKS:
   * 1. Maps the high-level 'VaultStrategyType' to the internal 'StrategyType'.
   * 2. Resolves the master strategy configuration to ensure valid risk parameters.
   * 3. Calculates the 'unlockAt' timestamp by adding the maturity period to the current UTC time.
   * 4. Persists the record to the database.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **UTC Anchoring:** All financial lifecycle events use UTC to prevent regional daylight savings overlaps from prematurely unlocking funds.
   * **Normalization:** Referencing 'strategyId' (master record) instead of hardcoding percentage splits in the vault record allows for dynamic portfolio rebalancing.
   */
  public async createVault(userId: string, period: number, strategy: VaultStrategyType): Promise<Vaults> {
    this.context.logger.debug({ userId, period, strategy }, 'Creating vault record...');

    // 1. Domain Mapping.
    // WHY: Decouples the API/Gateway layer terminology from the internal database schema.
    const strategyMapping: Record<VaultStrategyType, StrategyType> = {
      [VaultStrategyType.STABILITY]: StrategyType.STABILITY,
      [VaultStrategyType.WEALTH]: StrategyType.WEALTH,
    };

    const strategyRecord = await this.prisma.strategies.findFirst({
      where: { type: strategyMapping[strategy] },
    });

    if (!strategyRecord) {
      // WHY: Fatal error as we cannot instantiate a vault without valid risk parameters.
      throw new Error(`Strategy ${strategy} not found in master configuration`);
    }

    // 2. Lifecycle Orchestration.
    const now = DateTime.now().toUTC();
    const startedAt = now.toJSDate();
    const unlockAt = now.plus({ years: period }).toJSDate();

    this.context.logger.info({ userId, strategy, period }, 'Persisting new vault to database...');

    // 3. Database Persistence.
    const vault = await this.prisma.vaults.create({
      data: {
        userId,
        strategyId: strategyRecord.id, // HOW: Links to the master rebalancing config.
        period,
        strategy,
        startedAt,
        unlockAt,
      },
    });

    this.context.logger.info({ vaultId: vault.id }, 'Vault record successfully persisted');

    return vault;
  }

  /**
   * getVaultDetails
   *
   * Retrieves the active investment profile for the authenticated user.
   *
   * HOW IT WORKS:
   * 1. Resolves the user identity from the security context.
   * 2. Scopes the database query to the current 'userId'.
   *
   * WHY: Essential for populating the 'My Vault' overview in the mobile app.
   */
  public async getVaultDetails(): Promise<Vaults | null> {
    const userId = this.context.currentUser?.id;

    if (!userId) {
      // WHY: Returns null for unauthenticated requests to prevent data leakage.
      return null;
    }

    const vault = await this.prisma.vaults.findFirst({
      where: {
        userId, // HOW: Critical ownership check to prevent IDOR.
      },
    });

    if (!vault) {
      return null;
    }

    return vault;
  }
}
