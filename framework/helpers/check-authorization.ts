// Application imports
import { verifyJWS } from '@framework/helpers/jws'; // Import the verifyJWS helper to perform the actual token verification and payload extraction.
import type { Context } from '@framework/interfaces/context'; // Import the Context interface to access the structured logger for tracing and observability.

/**
 * AuthorizationResult Interface
 *
 * Defines the structured outcome of a security validation check.
 */
interface AuthorizationResult {
  /**
   * The subject (user ID) from the token payload.
   * WHY: The primary key for all user-specific operations downstream.
   */
  userId: string | null;

  /**
   * Whether the token was successfully verified against the system's public key.
   * WHY: Provides a clear boolean flag for simple filtering in auth guards.
   */
  verified: boolean;
}

/**
 * checkAuthorization Helper
 *
 * High-level utility to validate a JWS token and extract the identity it carries.
 *
 * HOW IT WORKS:
 * 1. It receives a raw token string from the caller (resolver, gateway, or consumer).
 * 2. It delegates the complex cryptographic verification to the `verifyJWS` framework helper.
 * 3. It parses the result to return a simplified `AuthorizationResult`.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Centralized Security:** Ensures all parts of the application use the same logic and keys for identity verification.
 * 2. **Abstraction:** Shields business logic from JWT-specific details like issuer/audience checks or payload parsing.
 * 3. **Observability:** Injects the `logger` from the context to ensure all auth attempts are traceable back to the request ID.
 *
 * @param token - The JWS token string to be verified.
 * @param context - The execution context which provides the logger for debugging and auditing.
 * @returns {Promise<AuthorizationResult>} - A promise that resolves to the verification status and user ID.
 */
export const checkAuthorization = async (token: string, context: Context): Promise<AuthorizationResult> => {
  // Log the received token attempt at the debug level to assist with security audits and troubleshooting.
  context.logger.debug(`Token: ${token}`);

  // Call the core JWS verification logic.
  // WHY: verifyJWS handles the heavy lifting of public key rotation, expiration checks, and signature validation.
  const verified = await verifyJWS(token, {}, context.logger);

  // If verification fails (e.g., expired or tampered token), return a failed result immediately.
  if (!verified) {
    // WHY: Standardizes the failure response to prevent information leakage to the caller while informing the internal logic.
    return {
      userId: null,
      verified: false,
    };
  }

  // If the token is valid, return the 'sub' claim as the user ID.
  // WHY: The 'sub' claim is the standard JWT field for identifying the subject of the token.
  return {
    userId: (verified.payload.sub as string) || null,
    verified: true,
  };
};
