// Module imports
import { Locale } from '@prisma/client'; // Application-wide locale enumeration.
import * as z from 'zod'; // Zod validation engine.

/**
 * LoginOrSingupValidation
 *
 * HOW IT WORKS:
 * Validates the minimum required payload for third-party auth flows.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Identity Bootstrapping:** Requires core identity markers (Email, FullName) that are essential for the initial user creation.
 * **Locale Enforcement:** Ensures the user's preferred language is captured during the very first interaction.
 */
export const LoginOrSingupValidation = z.object({
  fullName: z.string().min(1).max(255),
  email: z.string().email(), // HOW: Enforces standard RFC 5322 email formatting.
  locale: z.enum(Object.values(Locale) as [string, ...string[]]), // HOW: Restricts to supported system locales.
  authProviderUserId: z.string().min(1), // WHY: Essential for mapping to external identity providers (Apple).
  identityToken: z.string().min(1), // WHY: Required for cryptographic proof of identity.
});
