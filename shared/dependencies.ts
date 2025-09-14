// Application imports
import { createDatabase } from '@framework/dependencies/database';
import { createI18n } from '@framework/dependencies/i18n';
import { Context } from '@framework/interfaces/context';
import { IDatabase } from '@framework/interfaces/database';

export class Dependencies {
  private readonly context: Context;
  private database!: IDatabase;

  constructor(context: Context) {
    this.context = context;
  }

  public async load(): Promise<Context> {
    this.context.logger.debug('Loading dependencies...');

    const i18n = createI18n(this.context);

    const database = createDatabase(this.context);

    this.database = database;

    this.context.logger.info('Dependencies loaded');

    return { ...this.context, i18n, database };
  }

  public async close(): Promise<void> {
    this.context.logger.debug('Closing dependencies...');

    await this.database.disconnect();

    this.context.logger.info('Dependencies closed');
  }
}

export const createDependencies = (context: Context): Dependencies => {
  return new Dependencies(context);
};
