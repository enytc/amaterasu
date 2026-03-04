// Application imports
import config from '@config/configuration'; // Global configuration.
import { Context } from '@framework/interfaces/context'; // Context interface.
import { IInternationalization } from '@framework/interfaces/i18n'; // I18n interface.

// Module imports
import parser from 'accept-language-parser'; // Parses HTTP Accept-Language headers.
import { I18n } from 'i18n'; // Core i18n library.
import path from 'path'; // Path manipulation.

/**
 * Internationalization Class
 * Wraps the 'i18n' library to provide a clean, context-aware translation API.
 * Handles locale detection, fallback, and translation lookup.
 */
export class Internationalization implements IInternationalization {
  private readonly context: Context; // Application context for logging.
  private readonly i18n: I18n; // The underlying i18n instance.

  /**
   * Initializes the I18n wrapper.
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;

    this.i18n = new I18n({
      objectNotation: true, // Allows nested JSON keys (e.g. "user.name").
      defaultLocale: config.business.i18n.defaultLocale, // Fallback locale from config.
      directory: path.join(process.cwd(), 'locales'), // Location of translation files.
      updateFiles: false, // Disable writing missing keys to files in runtime (read-only).
    });
  }

  /**
   * Sets the current locale based on an HTTP Accept-Language string.
   * Parses the string and picks the best matching supported locale.
   *
   * @param locale The Accept-Language header value.
   */
  public setLocale(locale: string): void {
    const parsedLocale = parser.parse(locale);

    // Robust Fallback: If parsing fails or returns empty, stick to the default locale.
    // Previous behavior of throwing error was brittle for empty headers.
    if (parsedLocale.length === 0) {
      this.context.logger.warn(`Failed to parse locale: "${locale}". Keeping default.`);
      return;
    }

    const matchedLocale = parsedLocale[0].code;
    this.i18n.setLocale(matchedLocale);

    this.context.logger.debug(`Locale set to ${matchedLocale}`);
  }

  /**
   * Returns the currently active locale code.
   */
  public getLocale(): string {
    return this.i18n.getLocale();
  }

  /**
   * Returns a list of all available locales.
   */
  public getLocales(): Array<string> {
    return this.i18n.getLocales();
  }

  /**
   * Translates a key with optional parameters.
   * @param key The translation key (dot notation).
   * @param params Key-value pairs for interpolation.
   * @returns The translated string.
   */
  public translate(key: string, params: Record<string, string> = {}) {
    return this.i18n.__(key, params);
  }

  /**
   * Pluralizes a translation based on count.
   * @param key The translation key.
   * @param count The numeric value to determine plurality.
   * @returns The pluralized string.
   */
  public pluralize(key: string, count: number): string {
    return this.i18n.__n(key, key, count);
  }
}

/**
 * Factory function to create an I18n instance.
 * @param context The application context.
 * @returns A new Internationalization instance.
 */
export const createI18n = (context: Context): Internationalization => {
  return new Internationalization(context);
};
