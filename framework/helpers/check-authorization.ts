// Application imports
import { verifyJWS } from '@framework/helpers/jws'; // Import the verifyJWS helper to perform the actual token verification logic
import type { Context } from '@framework/interfaces/context'; // Import the Context interface to ensure type safety for the context parameter

/**
 * Result of the authorization check.
 */
interface AuthorizationResult {
  userId: string | null; // The subject (user ID) from the token payload, or null if verification failed
  verified: boolean; // Whether the token was successfully verified
}

/**
 * Checks if a JWS token is valid and extracts the user ID.
 *
 * @param token - The JWS token string to be verified.
 * @param context - The execution context which provides the logger for debugging.
 * @returns {Promise<AuthorizationResult>} - A promise that resolves to an object containing verification status and user ID.
 */
export const checkAuthorization = async (token: string, context: Context): Promise<AuthorizationResult> => {
  // Log the received token at the debug level to assist with troubleshooting and audit trails
  context.logger.debug(`Token: ${token}`);

  // Call the verifyJWS function with the provided token.
  // Issuer and Audience are now managed internally by the JWS helper.
  const verified = await verifyJWS(token, {}, context.logger);

  // Check if the verification result is falsy (e.g., null), which indicates an invalid or expired token
  if (!verified) {
    // Return an object indicating failure with no user ID
    return {
      userId: null,
      verified: false,
    };
  }

  // If the token is successfully verified, return the user ID from the 'sub' claim and set verified to true
  return {
    userId: (verified.payload.sub as string) || null,
    verified: true,
  };
};
