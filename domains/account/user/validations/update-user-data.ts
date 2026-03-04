import { Country, Currency, DocumentType, Locale } from '@prisma/client';
import { documentUtils } from '@shared/helpers/document';
import { DateTime } from 'luxon';
import * as z from 'zod';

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
      const format = data.locale === Locale.PT ? 'dd/MM/yyyy' : 'MM/dd/yyyy';
      const dt = DateTime.fromFormat(data.dateOfBirth, format);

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
