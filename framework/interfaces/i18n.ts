/**
 * IInternationalization Interface
 *
 * Defines the contract for the translation and localization (i18n) engine.
 *
 * HOW IT WORKS:
 * 1. It loads translation JSON files from across the domains.
 * 2. It manages the active locale for the current execution context (e.g., based on the 'Accept-Language' header).
 * 3. It provides utilities for string lookup, variable interpolation, and pluralization.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Global Reach:** Standardizes how the application communicates with users in multiple languages.
 * 2. **Context-Aware:** By allowing the locale to be set per context, it ensures that even in background jobs (like sending emails), the user's preferred language is respected.
 * 3. **Decoupling:** Business logic refers to keys (e.g., `errors.not_found`) instead of hardcoded English strings, making it easier to manage content changes.
 */
export interface IInternationalization {
  /**
   * Sets the active locale for the current context/request.
   * WHY: Allows the system to adapt its output language dynamically based on the user's preference or system settings.
   * @param locale The locale code (e.g., 'en', 'pt-BR').
   */
  setLocale(locale: string): void;

  /**
   * Gets the currently active locale.
   * WHY: Required for identifying which set of translation files is currently being accessed.
   */
  getLocale(): string;

  /**
   * Returns a list of all supported locales in the application.
   * WHY: Used for validation (checking if a requested locale is available) and UI generation.
   */
  getLocales(): Array<string>;

  /**
   * Translates a text key into the active locale's string.
   * WHY: The primary method for generating user-facing text without hardcoding.
   * @param key The lookup key in the translation JSON files (e.g., 'domains.auth.login_success').
   * @param params Optional key-value pairs for variable interpolation (e.g., "Hello {{name}}").
   */
  translate(key: string, params?: Record<string, string>): string;

  /**
   * Handles linguistic pluralization based on a numeric count.
   * WHY: Correctly handles grammatical variations (singular vs. plural) which vary significantly across languages.
   * @param key The lookup key representing the plural-aware string.
   * @param count The number to determine which plural form (zero, one, many) to use.
   */
  pluralize(key: string, count: number): string;
}
