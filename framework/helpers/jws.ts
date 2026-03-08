// Application imports
import { graphqlConfig } from '@framework/graphql/configuration';
import { generateUUID } from '@framework/helpers/uuid';
import { systemConfig } from '@framework/system/configuration';

// Module imports
import type { JSONWebKeySet, JWTHeaderParameters, JWTPayload } from 'jose';
import { calculateJwkThumbprint, createLocalJWKSet, decodeJwt, exportJWK, importPKCS8, importSPKI, jwtVerify, SignJWT } from 'jose';
import pino from 'pino';

type Key = Awaited<ReturnType<typeof importPKCS8>>;

// Memory cache for imported keys
let cachedPrivateKey: Key | null = null;
let cachedJWKS: JSONWebKeySet | null = null;

/**
 * Retrieves the private key for signing JWS tokens.
 * Uses the raw RSA private key (PEM format) from environment variables.
 *
 * @returns {Promise<Key>} The private key.
 * @throws {Error} If the private key cannot be imported.
 */
const getPrivateKey = async (): Promise<Key> => {
  if (cachedPrivateKey) {
    return cachedPrivateKey;
  }

  try {
    // Import the PKCS#8 key directly from the string
    cachedPrivateKey = await importPKCS8(systemConfig.jws.privateKey, 'RS256', { extractable: true });
    return cachedPrivateKey;
  } catch (error) {
    throw new Error(`Failed to import JWS private key: ${(error as Error).message}`);
  }
};

/**
 * Retrieves the public key for verifying JWS tokens.
 *
 * @returns {Promise<string[]>} List of public key contents.
 */
const getPublicKeys = async (): Promise<string[]> => {
  return [systemConfig.jws.publicKey];
};

/**
 * Generates and caches the JSON Web Key Set (JWKS) from public keys.
 *
 * @returns {Promise<JSONWebKeySet>} The JWKS object.
 */
export const getJWKS = async (): Promise<JSONWebKeySet> => {
  if (cachedJWKS) {
    return cachedJWKS;
  }

  const publicKeys = await getPublicKeys();
  const jwksKeys = [];

  for (const pem of publicKeys) {
    try {
      // Import the SPKI key directly from the string
      const key = await importSPKI(pem, 'RS256', { extractable: true });
      const jwk = await exportJWK(key);
      jwk.kid = await calculateJwkThumbprint(jwk, 'sha256');
      jwk.use = 'sig';
      jwk.alg = 'RS256';
      jwksKeys.push(jwk);
    } catch (error) {
      // We use console.warn here as this helper might be used in contexts without a logger instance
      console.warn('Failed to parse a public key, skipping...', error);
    }
  }

  cachedJWKS = {
    keys: jwksKeys,
  };

  return cachedJWKS;
};

/**
 * Generate a JWS (Signed JWT)
 *
 * @param payload The payload to sign
 * @param options Signing options (issuer, audience)
 * @returns {Promise<string>} The generated JWT
 */
export const signJWS = async (
  payload: JWTPayload,
  options: {
    issuer?: string;
    audience?: string;
  } = {},
): Promise<string> => {
  const alg = 'RS256';
  const privateKey = await getPrivateKey();
  const privateJwk = await exportJWK(privateKey);
  const kid = await calculateJwkThumbprint(privateJwk, 'sha256');

  const jwt = new SignJWT(payload)
    .setProtectedHeader({ alg, kid })
    .setJti(generateUUID())
    .setIssuedAt()
    .setIssuer(options.issuer || graphqlConfig.jws.issuer)
    .setAudience(options.audience || graphqlConfig.jws.audience)
    .setExpirationTime(graphqlConfig.jws.expirationDate);

  return jwt.sign(privateKey);
};

/**
 * Verify a JWS (Signed JWT) using a local JWKS
 *
 * @param token The token to verify
 * @param options Verification options (issuer, audience)
 * @param logger Optional logger to log errors
 * @returns {Promise<{ payload: JWTPayload; protectedHeader: JWTHeaderParameters } | null>} The verified token data or null
 */
export const verifyJWS = async (
  token: string,
  options: {
    issuer?: string;
    audience?: string;
  } = {},
  logger?: pino.Logger,
): Promise<{ payload: JWTPayload; protectedHeader: JWTHeaderParameters } | null> => {
  const jwks = await getJWKS();
  const JWKS = createLocalJWKSet(jwks);

  try {
    const { payload, protectedHeader } = await jwtVerify(token, JWKS, {
      issuer: options.issuer || graphqlConfig.jws.issuer,
      audience: options.audience || graphqlConfig.jws.audience,
    });

    return { payload, protectedHeader };
  } catch (error) {
    if (logger) {
      const err = error as Error;
      // Security: We log the full error object only at debug level to prevent token leakage
      // from the 'jose' library in production (info/error levels).
      logger.debug({ error }, 'JWS verification internal error');
      logger.error({ message: err.message }, 'JWS verification failed');
    }

    return null;
  }
};

/**
 * Get the metadata (JTI and Expiration) from a token
 *
 * @param token The token to extract the metadata from
 * @returns {{ jti?: string; exp?: number } | undefined} The metadata if found, otherwise undefined
 */
export const getJWTMetadata = (token: string): { jti?: string; exp?: number } | undefined => {
  try {
    const payload = decodeJwt(token);
    return {
      jti: payload.jti,
      exp: payload.exp,
    };
  } catch {
    return undefined;
  }
};
