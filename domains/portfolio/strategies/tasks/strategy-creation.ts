// Application imports
import { ITask } from '@framework/interfaces/task'; // Contract for one-off background tasks.
import { Context } from '@framework/interfaces/context'; // Application context containing dependency injection.

// Module imports
import { StrategyType } from '@prisma/client'; // Enum representing the strategy risk/stability profiles.

/**
 * StrategyCreationTask Class
 *
 * This task is responsible for initializing the system with default investment strategies.
 * It populates the database with predefined profiles for stability and wealth growth.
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
   * Task execution logic.
   * Creates the initial set of investment strategies in the database.
   *
   * @param context The application context enriched with database and logger.
   */
  public async handler(context: Context): Promise<void> {
    // Log the start of the task for traceability.
    context.logger.info('Starting strategy creation task...');

    // Retrieve the Prisma client from the context.
    // We assume the TaskRunner has successfully connected to the database.
    const client = context.database?.getClient();

    if (!client) {
      // If the client is missing, we cannot proceed.
      // This is a safety check against configuration errors.
      context.logger.error('Prisma client not found in context. Aborting task.');
      throw new Error('Database client not initialized');
    }

    // Execute the creation logic inside a database transaction to ensure atomicity.
    // This prevents a scenario where one strategy is created but the other fails.
    await client.$transaction(async (tx) => {
      // --- First Strategy: Stability ---
      context.logger.info('Checking for "Stability" strategy...');

      // Check if a strategy with the same type already exists to avoid duplicates.
      const stabilityExists = await tx.strategies.findFirst({
        where: { type: StrategyType.STABILITY },
      });

      if (!stabilityExists) {
        context.logger.info('Creating "Stability" strategy...');

        // Persist the stability-focused strategy.
        // This profile prioritizes preservation of capital using a high USDC allocation.
        await tx.strategies.create({
          data: {
            name: 'I want stability',
            type: StrategyType.STABILITY,
            // Use the allocation defined in the global configuration.
            allocation: context.config.business.strategy.stability,
          },
        });

        context.logger.info('Stability strategy created successfully');
      } else {
        context.logger.info('Stability strategy already exists, skipping creation.');
      }

      // --- Second Strategy: Wealth ---
      context.logger.info('Checking for "Wealth" strategy...');

      // Check if a strategy with the same type already exists.
      const wealthExists = await tx.strategies.findFirst({
        where: { type: StrategyType.WEALTH },
      });

      if (!wealthExists) {
        context.logger.info('Creating "Wealth" strategy...');

        // Persist the wealth-focused strategy.
        // This profile aims for higher growth by increasing exposure to BTC and ETH.
        await tx.strategies.create({
          data: {
            name: 'I want to be rich',
            type: StrategyType.WEALTH,
            // Use the allocation defined in the global configuration.
            allocation: context.config.business.strategy.wealth,
          },
        });

        context.logger.info('Wealth strategy created successfully');
      } else {
        context.logger.info('Wealth strategy already exists, skipping creation.');
      }
    });

    // Log final completion status.
    context.logger.info('Strategy creation task finished');
  }
}
