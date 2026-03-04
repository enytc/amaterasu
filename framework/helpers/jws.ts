// Application imports
import { graphqlConfig } from '@framework/graphql/configuration';
import { generateUUID } from '@framework/helpers/uuid';

// Module imports
import { readdir, readFile } from 'fs/promises';
import type { JSONWebKeySet, JWTPayload } from 'jose';
import { calculateJwkThumbprint, createLocalJWKSet, decodeJwt, exportJWK, importPKCS8, importSPKI, jwtVerify, SignJWT } from 'jose';
import { join } from 'path';

type Key = Awaited<ReturnType<typeof importPKCS8>>;

// Memory cache for imported keys
let cachedPrivateKey: Key | null = null;
let cachedJWKS: JSONWebKeySet | null = null;

/**
 * Retrieves the private key for signing JWS tokens.
 * Attempts to load from multiple locations.
 *
 * @returns {Promise<Key>} The private key.
 * @throws {Error} If the private key cannot be found.
 */
const getPrivateKey = async (): Promise<Key> => {
  if (cachedPrivateKey) {
    return cachedPrivateKey;
  }

  const paths = ['/vault/secrets/jws-private.pem', './jws-private.pem'];

  for (const path of paths) {
    try {
      const content = await readFile(path, 'utf-8');
      cachedPrivateKey = await importPKCS8(content, 'RS256', { extractable: true });
      return cachedPrivateKey;
    } catch {
      continue;
    }
  }

  throw new Error('Private key not found');
};

/**
 * Retrieves all public keys for verifying JWS tokens.
 * Scans directories for files matching 'public*.pem'.
 *
 * @returns {Promise<string[]>} List of public key contents.
 * @throws {Error} If no public keys are found.
 */
const getPublicKeys = async (): Promise<string[]> => {
  const searchPaths = ['/vault/secrets', '.'];
  const keys: string[] = [];

  for (const dir of searchPaths) {
    try {
      const files = await readdir(dir);
      const publicKeys = files.filter((file) => file.startsWith('jws-public') && file.endsWith('.pem'));

      if (publicKeys.length === 0) continue;

      for (const file of publicKeys) {
        const content = await readFile(join(dir, file), 'utf-8');
        keys.push(content);
      }
    } catch {
      continue;
    }
  }

  if (keys.length === 0) {
    throw new Error('Public keys not found');
  }

  return keys;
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
 * @returns {Promise<{ payload: JWTPayload; protectedHeader: any } | null>}
 */
export const verifyJWS = async (
  token: string,
  options: {
    issuer?: string;
    audience?: string;
  } = {},
  logger?: any,
) => {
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
      logger.error({ error }, 'JWS verification failed');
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
