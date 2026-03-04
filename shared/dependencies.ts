// Application imports
import { createDatabase } from '@framework/dependencies/database';
import { createI18n } from '@framework/dependencies/i18n';
import { Context } from '@framework/interfaces/context';
import { IDatabase } from '@framework/interfaces/database';
import { createPaymentRailsProvider } from '@shared/adapters/payment-rails/factory';
import { createIdentityProvider } from '@shared/adapters/identity/factory';

/**
 * Dependencies Class
 *
 * Manages the loading and lifecycle of general shared dependencies.
 * These are safe to load in any service or task as they do not require
 * sensitive wallet or KMS secrets.
 */
export class Dependencies {
  private readonly context: Context;
  private database!: IDatabase;

  /**
   * Initializes the dependency loader.
   *
   * @param context The base application context.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * Loads general dependencies into the context.
   *
   * @returns A promise resolving to the enriched context.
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
   * Gracefully closes the general dependencies.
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
