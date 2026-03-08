// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error'; // Utility to propagate standardized GraphQL errors.

// Module imports
import { createRemoteJWKSet, jwtVerify } from 'jose'; // Industry-standard JWT library for JWS/JWKS operations.
import pino from 'pino'; // Structured logger for high-performance tracing.

/**
 * AppleAuthMode
 * WHY: Defines the context of the authentication attempt to allow for specific error handling strategies (e.g., GraphQL vs REST).
 */
export enum AppleAuthMode {
  GraphQL,
}

/**
 * verifyAppleIdentityToken
 *
 * Cryptographically validates an identity token issued by Apple's OIDC provider.
 *
 * HOW IT WORKS:
 * 1. Dynamically fetches Apple's public keys from their official JWKS endpoint.
 * 2. Uses 'jwtVerify' to validate the signature, issuer, audience, and algorithm (RS256).
 * 3. Implements specific error reporting based on the 'mode' (e.g., GraphQL formatting).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security:** Real-time JWKS fetching ensures we always have the latest keys during Apple's periodic rotations.
 * 2. **Auditability:** Logs failures with masked sensitivity to aid debugging without leaking user tokens.
 * 3. **Developer Experience:** Centralizes common social login validation logic into a reusable shared helper.
 */
export const verifyAppleIdentityToken = async (mode: AppleAuthMode, identityToken: string, audience: string, logger?: pino.Logger): Promise<void> => {
  const JWKS = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

  try {
    await jwtVerify(identityToken, JWKS, {
      issuer: 'https://appleid.apple.com',
      audience,
      algorithms: ['RS256'],
    });
  } catch (error) {
    if (logger) {
      const err = error as Error;
      // Security: Apple identity tokens can be leaked via jose error objects.
      // We only log the full error at debug level.
      logger.debug({ error }, 'Apple identity token verification internal details');
      logger.error({ message: err.message }, 'Apple identity token verification failed');
    }

    if (mode === AppleAuthMode.GraphQL) {
      throwGraphQLError({
        message: 'Invalid identity token',
        code: 'PROVIDER_AUTH_FAILED',
        type: 'AUTHENTICATION_ERROR',
        displayable: true,
      });
    }

    throw new Error('Invalid identity token');
  }
};
