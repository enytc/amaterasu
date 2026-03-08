// Module imports
import { AddressValidation } from '@domains/account/address/validations/address'; // Address validation.
import { RegisterDeviceValidation } from '@domains/account/device/validations/register-device'; // Device validation.
import { UpdateUserDataValidation } from '@domains/account/user/validations/update-user-data'; // User profile validation.
import { saveSignedAgreementValidation } from '@domains/cashflows/kyc/validations/kyc'; // KYC validation.
import { z } from 'zod'; // Zod validation library.

/**
 * completeOnboardingValidation
 *
 * Validates the input for the complete onboarding process.
 * HOW IT WORKS:
 * It composes existing domain-specific validations into a single onboarding schema.
 * This ensures consistency and reuses business rules defined in each domain.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Reusability:** Avoids duplicating validation logic for profile, device, and KYC.
 * 2. **Maintainability:** Changes to domain-specific validations automatically reflect here.
 * 3. **Composition:** Structured to match the multi-object payload required by the onboarding process.
 */
export const completeOnboardingValidation = z.object({
  profile: UpdateUserDataValidation,
  device: RegisterDeviceValidation,
  location: AddressValidation,
  identity: saveSignedAgreementValidation,
});

/**
 * CompleteOnboardingInput
 *
 * Type definition inferred from the Zod validation.
 */
export type CompleteOnboardingInput = z.infer<typeof completeOnboardingValidation>;
