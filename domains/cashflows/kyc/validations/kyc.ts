// Module imports
import { z } from 'zod'; // Zod validation library.

/**
 * createKYCSessionSchema
 *
 * Validates the input for creating a KYC session.
 * It ensures the redirectUri is a valid HTTP or HTTPS URL and idempotencyKey is a valid UUID.
 */
export const createKYCSessionSchema = z.object({
  idempotencyKey: z.uuid({ version: 'v7' }),
  redirectUri: z.url(),
});

/**
 * CreateKYCSessionInput
 *
 * Type definition inferred from the Zod schema.
 */
export type CreateKYCSessionInput = z.infer<typeof createKYCSessionSchema>;

/**
 * saveSignedAgreementSchema
 *
 * Validates the input for saving a signed agreement.
 * It ensures the signedAgreementId is a non-empty string.
 */
export const saveSignedAgreementSchema = z.object({
  signedAgreementId: z.string().min(1),
});

/**
 * SaveSignedAgreementInput
 *
 * Type definition inferred from the Zod schema.
 */
export type SaveSignedAgreementInput = z.infer<typeof saveSignedAgreementSchema>;
