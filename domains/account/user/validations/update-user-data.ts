// Application imports
import { Country, Currency, DocumentType, Locale } from '@prisma/client'; // System-wide shared enumerations.
import { parseBirthDate } from '@shared/helpers/date'; // WHY: Normalizes varying date strings based on locale.
import { documentUtils } from '@shared/helpers/document'; // WHY: Provides domain-specific patterns for identity documents.
import { DateTime } from 'luxon'; // WHY: Industry-standard immutable time manipulation.
import * as z from 'zod'; // Zod validation engine.

/**
 * UpdateUserDataValidation
 *
 * Comprehensive validation engine for core identity profile updates.
 *
 * HOW IT WORKS:
 * 1. Defines structural constraints for each identity field (Length, Enums).
 * 2. Implements a refinement to validate 'documentNumber' against its specific 'documentType'.
 * 3. Implements an age refinement to ensure the user is at least 18 years old.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Contextual Validation:** Document validity depends on the type (e.g., CPF vs Passport); simple regex isn't enough.
 * **Compliance:** Age verification is mandatory for financial operations in most jurisdictions.
 * **UX-Friendly Errors:** Uses 'path' mapping in refinements to show errors on the specific offending field.
 */
export const UpdateUserDataValidation = z
  .object({
    fullName: z.string().min(1).max(255),
    displayName: z.string().min(1).max(18).optional().nullable(),
    documentType: z.enum(Object.values(DocumentType) as [string, ...string[]]),
    documentNumber: z.string().min(1),
    country: z.enum(Object.values(Country) as [string, ...string[]]),
    currency: z.enum(Object.values(Currency) as [string, ...string[]]),
    locale: z.enum(Object.values(Locale) as [string, ...string[]]),
    dateOfBirth: z.string().min(1),
  })
  .refine(
    (data) => {
      // HOW: Dispatches to the appropriate validation logic based on the selected document type.
      const config = documentUtils[data.documentType as keyof typeof documentUtils];
      return config ? config.validate(data.documentNumber) : false;
    },
    {
      message: 'Invalid document number for the selected document type',
      path: ['documentNumber'],
    },
  )
  .refine(
    (data) => {
      // HOW: Parses the localized date string and calculates the delta in years.
      const dt = parseBirthDate(data.dateOfBirth, data.locale as Locale);

      if (!dt.isValid) {
        return false;
      }

      const age = DateTime.now().diff(dt, 'years').years;
      return age >= 18;
    },
    {
      message: 'You must be at least 18 years old',
      path: ['dateOfBirth'],
    },
  );
