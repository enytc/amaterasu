/**
 * IInternationalization Interface
 *
 * Defines the API for the i18n wrapper.
 * Provides locale management and translation utilities.
 */
export interface IInternationalization {
  /**
   * Sets the active locale for the current context/request.
   * @param locale The locale code (e.g., 'en', 'pt-BR').
   */
  setLocale(locale: string): void;

  /**
   * Gets the currently active locale.
   */
  getLocale(): string;

  /**
   * Returns a list of all supported locales in the application.
   */
  getLocales(): Array<string>;

  /**
   * Translates a text key.
   * @param key The lookup key in the translation JSON files.
   * @param params Optional key-value pairs for variable interpolation (e.g., "Hello {{name}}").
   */
  translate(key: string, params?: Record<string, string>): string;

  /**
   * Handles pluralization based on a count.
   * @param key The lookup key.
   * @param count The number to determine singular/plural form.
   */
  pluralize(key: string, count: number): string;
}
