// Module imports
import * as z from 'zod'; // Zod validation engine.

/**
 * LogoutValidation
 *
 * HOW IT WORKS:
 * Ensures the JWS token is provided for session termination.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Security:** The token is required to identify the specific 'jti' for blacklisting.
 */
export const LogoutValidation = z.object({
  token: z.string().min(1),
});
