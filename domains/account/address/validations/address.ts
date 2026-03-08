// Module imports
import { z } from 'zod'; // Zod validation engine.

/**
 * AddressValidation
 *
 * HOW IT WORKS:
 * Enforces schema constraints for geographic identity data.
 * Validates mandatory fields while allowing optionality for 'streetNumber' (required for some jurisdictions but not all).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Compliance:** Collecting structured address data is mandatory for AML/KYC and payment processing.
 * **Geospatial Tracking:** Location and Timezone are captured to assist in risk assessment and audit logging.
 */
export const AddressValidation = z.object({
  city: z.string().min(1),
  region: z.string().min(1),
  postalCode: z.string().min(1),
  street: z.string().min(1),
  streetNumber: z.string().nullable(), // WHY: Nullable to accommodate regions with non-numbered building identifying schemes.
  location: z.string().min(1), // HOW: Usually captured as a composite string (e.g., Lat,Long or formatted full address).
  timezone: z.string().min(1), // WHY: Essential for transaction timestamp normalization.
  isoCountryCode: z.string().min(1), // WHY: Strictly required for cross-border compliance (ISO 3166-1 alpha-2).
  country: z.string().min(1),
});

/**
 * AddressInput
 *
 * WHY: Inferred type to ensure TypeScript consumers stay in sync with the validation rules.
 */
export type AddressInput = z.infer<typeof AddressValidation>;
