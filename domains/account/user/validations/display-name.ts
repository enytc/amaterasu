// Module imports
import * as z from 'zod'; // Zod validation engine.

/**
 * DisplayNameValidation
 *
 * HOW IT WORKS:
 * Enforces string constraints (1-18 characters) for the user's display name.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **UI/UX Consistency:** Limits display name length to ensure it fits within mobile UI components (avatars, headers).
 */
export const DisplayNameValidation = z.object({
  displayName: z.string().min(1).max(18),
});
