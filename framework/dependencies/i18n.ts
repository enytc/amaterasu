// Application imports
import config from '@config/configuration';
import { Context } from '@framework/interfaces/context';
import { IInternationalization } from '@framework/interfaces/i18n';

// Module imports
import parser from 'accept-language-parser';
import { I18n } from 'i18n';
import path from 'path';

export class Internationalization implements IInternationalization {
  private readonly context: Context;
  private readonly i18n: I18n;

  constructor(context: Context) {
    this.context = context;

    this.i18n = new I18n({
      objectNotation: true,
      defaultLocale: config.framework.i18n.defaultLocale,
      directory: path.join(process.cwd(), 'locales'),
    });
  }

  public setLocale(locale: string): void {
    const parsedLocale = parser.parse(locale);

    if (parsedLocale.length === 0) {
      throw new Error(`Invalid locale: ${locale}`);
    }

    this.i18n.setLocale(parsedLocale[0].code);

    this.context.logger.info(`Locale set to ${locale}`);
  }

  public getLocale(): string {
    return this.i18n.getLocale();
  }

  public getLocales(): Array<string> {
    return this.i18n.getLocales();
  }

  public translate(key: string, params: Record<string, string> = {}) {
    return this.i18n.__(key, params);
  }

  public pluralize(key: string, count: number): string {
    return this.i18n.__n(key, key, count);
  }
}

export const createI18n = (context: Context): Internationalization => {
  return new Internationalization(context);
};
