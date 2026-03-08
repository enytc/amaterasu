// Application imports
import { graphqlConfig } from '@framework/graphql/configuration'; // Import GraphQL-specific auth settings (issuer, audience, expiry).
import { generateUUID } from '@framework/helpers/uuid'; // Import UUID generator for creating unique 'jti' (JWT ID) claims.
import { systemConfig } from '@framework/system/configuration'; // Import global system config for raw JWS keys.

// Module imports
import type { JSONWebKeySet, JWTHeaderParameters, JWTPayload } from 'jose'; // Import standard JWT types for type safety across the auth lifecycle.
import { calculateJwkThumbprint, createLocalJWKSet, decodeJwt, exportJWK, importPKCS8, importSPKI, jwtVerify, SignJWT } from 'jose'; // Import 'jose' primitives for secure cryptographic operations.
import pino from 'pino'; // Import pino types for structured logging of auth failures.

// Internal type for the imported KeyObject.
type Key = Awaited<ReturnType<typeof importPKCS8>>;

// Memory cache for imported keys to avoid redundant, expensive cryptographic parsing on every request.
let cachedPrivateKey: Key | null = null;
let cachedJWKS: JSONWebKeySet | null = null;

/**
 * getPrivateKey Helper (Internal)
 *
 * Converts the raw PEM string from environment variables into a usable KeyObject.
 *
 * WHY:
 * 1. **Performance:** Caches the result since keys don't change during the lifecycle of the process.
 * 2. **Security:** Using PKCS#8 format (RS256) ensures compatibility with modern security standards.
 */
const getPrivateKey = async (): Promise<Key> => {
  if (cachedPrivateKey) {
    return cachedPrivateKey;
  }

  try {
    // Import the private key. Note: RS256 is hardcoded as it's the repository's agreed standard.
    cachedPrivateKey = await importPKCS8(systemConfig.jws.privateKey, 'RS256', { extractable: true });
    return cachedPrivateKey;
  } catch (error) {
    // Fatal: If the private key is malformed, the system cannot issue tokens.
    throw new Error(`Failed to import JWS private key: ${(error as Error).message}`);
  }
};

/**
 * getPublicKeys Helper (Internal)
 *
 * Returns a list of public keys available for verification.
 * WHY: Future-proofing for automated key rotation (allowing multiple valid keys simultaneously).
 */
const getPublicKeys = async (): Promise<string[]> => {
  return [systemConfig.jws.publicKey];
};

/**
 * getJWKS Helper
 *
 * Generates the public key metadata set (JWKS) for external verification.
 *
 * HOW IT WORKS:
 * 1. Iterates over all active public keys.
 * 2. Converts them from PEM to JWK format.
 * 3. Calculates a unique 'kid' (Key ID) via SHA-256 thumbprint.
 */
export const getJWKS = async (): Promise<JSONWebKeySet> => {
  if (cachedJWKS) {
    return cachedJWKS;
  }

  const publicKeys = await getPublicKeys();
  const jwksKeys = [];

  for (const pem of publicKeys) {
    try {
      // Import and export to JWK format.
      const key = await importSPKI(pem, 'RS256', { extractable: true });
      const jwk = await exportJWK(key);

      // Metadata enrichment for standardized consumers (Stripe, AWS, etc).
      jwk.kid = await calculateJwkThumbprint(jwk, 'sha256');
      jwk.use = 'sig'; // Use as signature verification.
      jwk.alg = 'RS256'; // Algorithm identifier.

      jwksKeys.push(jwk);
    } catch (error) {
      // Non-fatal: Skip malformed keys but log for maintenance.
      console.warn('Failed to parse a public key, skipping...', error);
    }
  }

  cachedJWKS = {
    keys: jwksKeys,
  };

  return cachedJWKS;
};

/**
 * signJWS Function
 *
 * Creates a signed JWT for a given payload.
 *
 * HOW IT WORKS:
 * 1. Retrieves the private key and generates the 'kid'.
 * 2. Assembles the payload with standard claims (jti, iat, iss, aud, exp).
 * 3. Signs the header and payload with RS256.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Standards-Driven:** Includes all recommended security claims by default to prevent replay attacks.
 * 2. **Config-Centric:** Uses centralized configuration for audience and issuer, reducing developer error.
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
    .setProtectedHeader({ alg, kid }) // The 'kid' allows the verifier to find the correct public key in the JWKS.
    .setJti(generateUUID()) // Unique ID per token to enable JTI blacklisting.
    .setIssuedAt()
    .setIssuer(options.issuer || graphqlConfig.jws.issuer)
    .setAudience(options.audience || graphqlConfig.jws.audience)
    .setExpirationTime(graphqlConfig.jws.expirationDate);

  return jwt.sign(privateKey);
};

/**
 * verifyJWS Function
 *
 * Cryptographically validates a token and returns its payload.
 *
 * HOW IT WORKS:
 * 1. Generates a local key set from the JWKS.
 * 2. Performs strict validation of signature, issuer, and audience.
 * 3. Returns the decoded payload or null if invalid.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Zero-Trust:** Every verification checks the issuer and audience to prevent "token substitution" attacks.
 * 2. **Error Safety:** Wraps Jose's noisy throw-catch in a clean 'null' return for simpler logic in domain implementations.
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
      // Security: We log the full error only at debug level. The error message is logged at error level for diagnostics.
      logger.debug({ error }, 'JWS verification internal error');
      logger.error({ message: err.message }, 'JWS verification failed');
    }

    return null;
  }
};

/**
 * getJWTMetadata Helper
 *
 * Extracts metadata (JTI, EXP) without performing cryptographic verification.
 * WHY: Useful for rate-limiting or blacklisting checks before performing the expensive RSA verification.
 */
export const getJWTMetadata = (token: string): { jti?: string; exp?: number } | undefined => {
  try {
    const payload = decodeJwt(token);
    return {
      jti: payload.jti,
      exp: payload.exp,
    };
  } catch {
    return undefined; // Returns undefined if the token isn't even a valid JWT structure.
  }
};
