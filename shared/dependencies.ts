// Application imports
import { createI18n } from '@framework/dependencies/i18n';
import { Context } from '@framework/interfaces/context';

export class Dependencies {
  private readonly context: Context;

  constructor(context: Context) {
    this.context = context;
  }

  public async load(): Promise<Context> {
    this.context.logger.debug('Loading dependencies...');

    const i18n = createI18n(this.context);

    this.context.logger.info('Dependencies loaded');

    return { ...this.context, i18n };
  }

  public async close(): Promise<void> {
    this.context.logger.debug('Closing dependencies...');

    this.context.logger.info('Dependencies closed');
  }
}

export const createDependencies = (context: Context): Dependencies => {
  return new Dependencies(context);
};
