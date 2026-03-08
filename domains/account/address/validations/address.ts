// Module imports
import { z } from 'zod'; // Zod validation library.

/**
 * AddressValidation
 *
 * Validates the input for an address record.
 * It ensures all mandatory fields are present and streetNumber is optional/nullable.
 */
export const AddressValidation = z.object({
  city: z.string().min(1),
  region: z.string().min(1),
  postalCode: z.string().min(1),
  street: z.string().min(1),
  streetNumber: z.string().nullable(),
  location: z.string().min(1),
  timezone: z.string().min(1),
  isoCountryCode: z.string().min(1),
  country: z.string().min(1),
});

/**
 * AddressInput
 *
 * Type definition inferred from the Zod validation.
 */
export type AddressInput = z.infer<typeof AddressValidation>;
