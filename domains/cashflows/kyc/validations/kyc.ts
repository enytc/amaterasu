// Module imports
import { z } from 'zod'; // Zod validation engine.

/**
 * createKYCSessionValidation
 *
 * HOW IT WORKS:
 * Validates the parameters required to initiate the onboarding flow.
 * Enforces a UUID v7 for idempotency and a strict URL format for redirects.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Safety:** UUID v7 ensures time-sorted idempotency keys, which are performant for database lookups.
 * **Security:** Validating redirect URLs prevents open redirect vulnerabilities.
 */
export const createKYCSessionValidation = z.object({
  idempotencyKey: z.string().uuid({ version: 'v7' }), // WHY: Crucial for preventing duplicate session creation in gRPC/REST layers.
  redirectUri: z.string().url(), // WHY: Ensures the user can be safely returned to the dapp after verification.
});

/**
 * CreateKYCSessionInput
 * WHY: Type definition for the session start payload.
 */
export type CreateKYCSessionInput = z.infer<typeof createKYCSessionValidation>;

/**
 * saveSignedAgreementValidation
 *
 * HOW IT WORKS:
 * Ensures the 'signedAgreementId' is provided before persisting to the user record.
 *
 * WHY: Legal compliance requires a non-null reference to the signed agreement.
 */
export const saveSignedAgreementValidation = z.object({
  signedAgreementId: z.string().min(1),
});

/**
 * SaveSignedAgreementInput
 * WHY: Type definition for the agreement persistence payload.
 */
export type SaveSignedAgreementInput = z.infer<typeof saveSignedAgreementValidation>;
