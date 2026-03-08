import type { Context } from '@framework/interfaces/context'; // Application dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base implementation classes.

// Module imports
import { PrismaClient, StrategyType, Vaults, VaultStrategyType } from '@prisma/client'; // Strategy profiles (e.g., STABILITY, WEALTH).
import { DateTime } from 'luxon'; // Date and time utility for reliable calculations.

/**
 * VaultCreationResponse Type
 *
 * Returned after the record is successfully created.
 */
export type VaultCreationResponse = {
  id: string; // The UUID of the created vault.
  success: boolean; // True if the creation was successful.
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
   * Initializes the VaultImplementation.
   *
   * @param mode The execution mode (e.g., GraphQL).
   * @param context The application context.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    // Retrieve the Prisma client from the database dependency.
    this.prisma = this.context.database!.getClient();
  }

  /**
   * Creates a vault record for a user.
   *
   * HOW IT WORKS:
   * 1. Resolves the internal strategy record from the database.
   * 2. Calculates the investment lifecycle timestamps (startedAt and unlockAt).
   * 3. Persists the new Vault record with the resolved strategy ID.
   *
   * @param userId The unique ID of the user.
   * @param period The investment duration in years.
   * @param strategy The business logic strategy (STABILITY or WEALTH).
   * @returns The newly created Vault record.
   */
  public async createVault(userId: string, period: number, strategy: VaultStrategyType): Promise<Vaults> {
    this.context.logger.debug({ userId, period, strategy }, 'Creating vault record...');

    // 1. Resolve the internal strategy record from the strategies model.
    // WHY: We keep a reference to a master strategy configuration for dynamic allocation updates.
    // We use a mapping to ensure type safety between different domain enums without using 'any'.
    const strategyMapping: Record<VaultStrategyType, StrategyType> = {
      [VaultStrategyType.STABILITY]: StrategyType.STABILITY,
      [VaultStrategyType.WEALTH]: StrategyType.WEALTH,
    };

    const strategyRecord = await this.prisma.strategies.findFirst({
      where: { type: strategyMapping[strategy] },
    });

    if (!strategyRecord) {
      throw new Error(`Strategy ${strategy} not found in master configuration`);
    }

    // 2. Calculate the investment lifecycle timestamps.
    // Timestamps are anchored in UTC for global consistency across clusters.
    const now = DateTime.now().toUTC();
    const startedAt = now.toJSDate();
    const unlockAt = now.plus({ years: period }).toJSDate();

    this.context.logger.info({ userId, strategy, period }, 'Persisting new vault to database...');

    // 3. Create the new vault record.
    // NOTE: walletId was removed as part of the domain consolidation.
    const vault = await this.prisma.vaults.create({
      data: {
        userId,
        strategyId: strategyRecord.id,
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
   * Retrieves the investment vault details for the current authenticated user.
   *
   * HOW IT WORKS:
   * 1. Identifies the user from the secure session context.
   * 2. Queries the 'Vaults' table for the user's specific investment record.
   * 3. Returns the vault object if found, otherwise null.
   *
   * @returns A promise resolving to the Vaults record or null.
   */
  public async getVaultDetails(): Promise<Vaults | null> {
    // Extract the authenticated user ID.
    const userId = this.context.currentUser?.id;

    if (!userId) {
      // If no user is logged in, we cannot retrieve vault details.
      return null;
    }

    // Perform the database lookup.
    // Each user currently has a primary investment vault defining their strategy.
    const vault = await this.prisma.vaults.findFirst({
      where: {
        userId,
      },
    });

    if (!vault) {
      // If no vault record exists for this user, return null to signify no active strategy.
      return null;
    }

    // Return the found vault object.
    return vault;
  }
}
