// Module imports
import { Locale } from '@prisma/client'; // Prisma-generated enums for strict locale validation.
import { DateTime } from 'luxon'; // Industry-standard library for immutable date/time objects and heavy transformations.

/**
 * getBirthDateFormat
 *
 * Resolves the regional date presentation format based on the requesting user's geographic locale.
 *
 * HOW IT WORKS:
 * Maps the internal 'Locale' enum to standardized Luxon formatting strings ('dd/MM/yyyy' or 'MM/dd/yyyy').
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **I18n Compliance:** Ensures that dates are displayed to the user in the format they expect based on their country.
 * 2. **Centralization:** Prevents developers from hardcoding locale-specific logic across different UI or API layers.
 */
export function getBirthDateFormat(locale: Locale): string {
  switch (locale) {
    case Locale.PT:
      return 'dd/MM/yyyy';
    case Locale.EN:
      return 'MM/dd/yyyy';
    default:
      // WHY: Defaulting to US format (MM/dd/yyyy) as the global fallback standard.
      return 'MM/dd/yyyy';
  }
}

/**
 * parseBirthDate
 *
 * Parses a regional birth date string into a structured Luxon DateTime object.
 *
 * HOW IT WORKS:
 * 1. Resolves the locale-specific format string via 'getBirthDateFormat'.
 * 2. Utilizes Luxon's 'fromFormat' to perform strict parsing.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** Hides the underlying parsing complexity and library (Luxon) dependency from the business domains.
 * 2. **Type Safety:** Returns a rich DateTime object instead of a raw string or native Date, enabling easier transformations and comparisons downstream.
 */
export function parseBirthDate(date: string, locale: Locale): DateTime {
  const format = getBirthDateFormat(locale);
  return DateTime.fromFormat(date, format);
}
