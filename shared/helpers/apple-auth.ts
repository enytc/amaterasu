// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error';

// Module imports
import { createRemoteJWKSet, jwtVerify } from 'jose';
import pino from 'pino';

export enum AppleAuthMode {
  GraphQL,
}

/**
 * Verify Apple Identity Token
 *
 * @param mode The mode to handle errors
 * @param identityToken The identity token to verify
 * @param audience The audience to verify (Bundle ID or Client ID)
 * @param logger Optional logger to log errors
 * @returns {Promise<void>}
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
