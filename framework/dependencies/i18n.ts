// Application imports
import config from '@config/configuration'; // Import global configuration to access default locale settings.
import { Context } from '@framework/interfaces/context'; // Import Context for structured logging and dependency access.
import { IInternationalization } from '@framework/interfaces/i18n'; // Import interface to ensure contract adherence.

// Module imports
import parser from 'accept-language-parser'; // Parses HTTP 'Accept-Language' headers to detect user preference.
import { I18n } from 'i18n'; // The core i18n library providing translation and pluralization logic.
import path from 'path'; // Utility for resolving file system paths to locale files.

/**
 * Internationalization Class
 *
 * A production-ready wrapper around the 'i18n' library, providing context-aware translation services.
 *
 * HOW IT WORKS:
 * 1. Initializes the i18n engine with object notation and a dedicated translations directory.
 * 2. Provides methods for dynamic locale switching based on request headers.
 * 3. Exposes simplified wrappers for translation (__) and pluralization (__n) methods.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** Abstracts the complexity of the underlying i18n library behind a clean interface.
 * 2. **Object Notation:** Enables structured translation keys (e.g., 'auth.errors.invalid_password') for better organization as the app grows.
 * 3. **Observability:** Injects logs for every locale change to help debug i18n issues in multi-region deployments.
 */
export class Internationalization implements IInternationalization {
  private readonly context: Context; // Reference to the app context.
  private readonly i18n: I18n; // Internal i18n instance.

  /**
   * Initializes the I18n engine.
   *
   * @param context Application context.
   */
  constructor(context: Context) {
    this.context = context;

    // Instantiate and configure the engine.
    this.i18n = new I18n({
      objectNotation: true, // WHY: Critical for maintaining deep nested translation structures in JSON files.
      defaultLocale: config.business.i18n.defaultLocale, // WHY: Safe fallback if no locale is detected or provided.
      directory: path.join(process.cwd(), 'locales'), // WHY: Standardized location for all system translation files.
      updateFiles: false, // SECURITY: Prevents the app from mutating the source JSON files in production (read-only).
    });
  }

  /**
   * Sets the current locale based on an 'Accept-Language' header.
   *
   * HOW: Parses the complex header string into a priority array and selects the first valid code.
   * WHY: Enables automatic localiazation of error messages and UI text based on the client's browser settings.
   *
   * @param locale Header string (e.g., 'en-US,en;q=0.9,pt-BR;q=0.8').
   */
  public setLocale(locale: string): void {
    const parsedLocale = parser.parse(locale);

    // Guard: If header is malformed or missing, we silently stick to the default locale.
    if (parsedLocale.length === 0) {
      this.context.logger.warn({ header: locale }, 'Failed to parse Accept-Language header. Falling back to default.');
      return;
    }

    // Select the highest priority locale code.
    const matchedLocale = parsedLocale[0].code;
    this.i18n.setLocale(matchedLocale);

    this.context.logger.debug({ matchedLocale }, 'Application locale adjusted');
  }

  /**
   * Returns the current active locale.
   */
  public getLocale(): string {
    return this.i18n.getLocale();
  }

  /**
   * Returns a list of all supported locales found in the 'locales/' directory.
   */
  public getLocales(): Array<string> {
    return this.i18n.getLocales();
  }

  /**
   * Translates a specific key with interpolation support.
   *
   * @param key Fully qualified dot-notation key.
   * @param params Key-value pairs for string templates.
   */
  public translate(key: string, params: Record<string, string> = {}) {
    return this.i18n.__(key, params);
  }

  /**
   * Pluralizes a translation based on count.
   *
   * @param key The base translation key.
   * @param count Numeric value to trigger plural rules.
   */
  public pluralize(key: string, count: number): string {
    return this.i18n.__n(key, key, count);
  }
}

/**
 * createI18n Factory
 *
 * Instantiates the Internationalization service.
 *
 * @param context Application context.
 * @returns IInternationalization instance.
 */
export const createI18n = (context: Context): Internationalization => {
  return new Internationalization(context);
};
