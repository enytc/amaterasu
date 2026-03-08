// Module imports
import { Locale } from '@prisma/client'; // Prisma generated types.
import { DateTime } from 'luxon'; // Date manipulation library.

/**
 * getBirthDateFormat
 *
 * Returns the expected birth date format based on the user's locale.
 *
 * @param locale The user's locale (e.g., PT, EN).
 * @returns The date format string (e.g., 'dd/MM/yyyy' or 'MM/dd/yyyy').
 */
export function getBirthDateFormat(locale: Locale): string {
  // Map locales to their respective date formats.
  switch (locale) {
    case Locale.PT:
      return 'dd/MM/yyyy';
    case Locale.EN:
      return 'MM/dd/yyyy';
    default:
      // Fallback to standard ISO or a sensible default if locale is unknown.
      return 'MM/dd/yyyy';
  }
}

/**
 * parseBirthDate
 *
 * Parses a birth date string into a Luxon DateTime object based on the user's locale.
 * HOW IT WORKS:
 * It retrieves the correct format for the locale and uses luxon to parse the string.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** Hides the parsing complexity and library dependency from the callers.
 * 2. **Consistency:** Centralizes both the format and the parsing logic.
 *
 * @param date The birth date string.
 * @param locale The user's locale.
 * @returns A Luxon DateTime object representing the birth date.
 */
export function parseBirthDate(date: string, locale: Locale): DateTime {
  const format = getBirthDateFormat(locale);
  return DateTime.fromFormat(date, format);
}
