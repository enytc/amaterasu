// Application imports
import { createDatabase } from '@framework/dependencies/database'; // Factory for Prisma client initialization.
import { createI18n } from '@framework/dependencies/i18n'; // Factory for internationalization support.
import { Context } from '@framework/interfaces/context'; // Universal execution context.
import { IDatabase } from '@framework/interfaces/database'; // Database provider contract.
import { createIdentityProvider } from '@shared/adapters/identity/factory'; // Factory for identity verification provider.
import { createPaymentRailsProvider } from '@shared/adapters/payment-rails/factory'; // Factory for KYC/Payment provider.

/**
 * Dependencies
 *
 * Orchestrator class for managing the lifecycle of shared infrastructure components.
 *
 * HOW IT WORKS:
 * 1. Takes a base context and executes sequential loading of I18n, Databases, and Adapters.
 * 2. Returns an enriched context containing all initialized instances.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Centralization:** Prevents duplication of initialization logic across different entry points (REST, Kafka, Tasks).
 * 2. **Lifecycle Control:** Provides explicit 'load' and 'close' hooks to ensure graceful startups and shutdowns.
 */
export class Dependencies {
  private readonly context: Context; // Local reference to the execution context.
  private database!: IDatabase; // Persisted reference to the database instance for closure.

  /**
   * constructor
   * WHY: Injects the base context required for configuration and logging.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * load
   *
   * Initializes all registered shared dependencies in the correct order.
   *
   * HOW IT WORKS:
   * 1. Boots the I18n system for localization.
   * 2. Connects to the primary PostgreSQL/CockroachDB instance via Prisma.
   * 3. Instantiates "Safe" providers (Payment Rails & Identity) that don't depend on sensitive KMS secrets at this stage.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Order of Operations:** I18n and Database are fundamental dependencies that must be available before any adapter is instantiated.
   */
  public async load(): Promise<Context> {
    this.context.logger.debug('Loading general dependencies...');

    // 1. Initialize Localization
    this.context.logger.debug('Started loading I18n dependency...');
    const i18n = createI18n(this.context);
    this.context.logger.debug('Finished loading I18n dependency');

    // 2. Initialize Primary Database (Prisma)
    this.context.logger.debug('Started loading Database dependency...');
    const database = createDatabase(this.context);
    this.database = database;
    this.context.logger.debug('Finished loading Database dependency');

    // 3. Initialize Domain Providers (Safe ones)
    // WHY: We spread the context to ensure the factory receives the latest object reference.
    this.context.logger.debug('Started loading Payment Rails provider...');
    const paymentRailsProvider = createPaymentRailsProvider({ ...this.context, config: this.context.config });
    this.context.logger.debug('Finished loading Payment Rails provider');

    this.context.logger.debug('Started loading Identity provider...');
    const identityProvider = createIdentityProvider({ ...this.context, config: this.context.config });
    this.context.logger.debug('Finished loading Identity provider');

    this.context.logger.info('General dependencies loaded successfully');

    return {
      ...this.context,
      i18n,
      database,
      paymentRailsProvider,
      identityProvider,
    };
  }

  /**
   * close
   *
   * Performs graceful teardown of all active persistent connections.
   *
   * HOW IT WORKS:
   * Disconnects the Prisma client to release database connection pool handles.
   */
  public async close(): Promise<void> {
    this.context.logger.debug('Closing general dependencies...');

    if (this.database) {
      await this.database.disconnect();
    }

    this.context.logger.info('General dependencies closed');
  }
}

/**
 * Factory to create the general dependency loader.
 *
 * @param context The application context.
 * @returns An instance of the Dependencies class.
 */
export const createDependencies = (context: Context): Dependencies => {
  return new Dependencies(context);
};
