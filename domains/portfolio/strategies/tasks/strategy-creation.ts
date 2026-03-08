// Application imports
import { Context } from '@framework/interfaces/context'; // Application context containing dependency injection.
import { ITask } from '@framework/interfaces/task'; // Contract for one-off background tasks.

// Module imports
import { StrategyType } from '@prisma/client'; // Enum representing the strategy risk/stability profiles.

/**
 * StrategyCreationTask
 *
 * Seed-style background task responsible for initializing the platform's default investment profiles.
 *
 * HOW IT WORKS:
 * 1. Checks for the existence of 'STABILITY' and 'WEALTH' tiers.
 * 2. If missing, populates the 'strategies' table with predefined configurations from system-level business rules.
 * 3. Uses a database transaction to ensure either all or no strategies are created.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Consistency:** Hardcoding the base strategies in a task ensures that every environment (Dev, Staging, Prod) has identical performance profiles.
 * **Idempotency:** The check-before-create pattern allows this task to run on every system startup without corrupting data.
 */
export default class StrategyCreationTask implements ITask {
  /**
   * Flag indicating this task needs access to the SQL database.
   */
  public readonly requireDatabase: boolean = true;

  /**
   * Flag indicating this task does not publish events to Kafka.
   */
  public readonly requireDataStreaming: boolean = false;

  /**
   * List of schemas required (none for this task).
   */
  public readonly useSchemas: Array<string> = [];

  /**
   * handler
   *
   * HOW IT WORKS:
   * 1. Extracts the Prisma client.
   * 2. Wraps the seeding logic in a $transaction block.
   * 3. Maps global business config (from context.config) to database records.
   */
  public async handler(context: Context): Promise<void> {
    context.logger.info('Starting strategy creation task...');

    const client = context.database?.getClient();

    if (!client) {
      // WHY: Fatal error as the task cannot fulfill its purpose without persistence access.
      context.logger.error('Prisma client not found in context. Aborting task.');
      throw new Error('Database client not initialized');
    }

    // 1. Atomic seeding.
    // WHY: Use $transaction to prevent partial state where only one risk profile is available.
    await client.$transaction(async (tx) => {
      // --- Tier 1: Stability ---
      context.logger.info('Checking for "Stability" strategy...');

      const stabilityExists = await tx.strategies.findFirst({
        where: { type: StrategyType.STABILITY },
      });

      if (!stabilityExists) {
        context.logger.info('Creating "Stability" strategy...');

        // HOW: Persists a low-risk profile focusing on capital preservation.
        await tx.strategies.create({
          data: {
            name: 'I want stability',
            type: StrategyType.STABILITY,
            // WHY: Sourcing allocations from central config ensures business logic can be updated without redeploying the task.
            allocation: context.config.business.strategy.stability,
          },
        });

        context.logger.info('Stability strategy created successfully');
      } else {
        context.logger.info('Stability strategy already exists, skipping creation.');
      }

      // --- Tier 2: Wealth ---
      context.logger.info('Checking for "Wealth" strategy...');

      const wealthExists = await tx.strategies.findFirst({
        where: { type: StrategyType.WEALTH },
      });

      if (!wealthExists) {
        context.logger.info('Creating "Wealth" strategy...');

        // HOW: Persists a high-growth profile with increased volatile asset exposure.
        await tx.strategies.create({
          data: {
            name: 'I want to be rich',
            type: StrategyType.WEALTH,
            allocation: context.config.business.strategy.wealth,
          },
        });

        context.logger.info('Wealth strategy created successfully');
      } else {
        context.logger.info('Wealth strategy already exists, skipping creation.');
      }
    });

    context.logger.info('Strategy creation task finished');
  }
}
