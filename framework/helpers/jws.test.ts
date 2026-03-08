/**
 * Unit Tests for JWS Helper
 *
 * This test suite comprehensively covers the `signJWS`, `verifyJWS`, `getJWKS`,
 * and `getJWTMetadata` functions, including edge cases, invalid inputs,
 * and stress testing for concurrent operations.
 *
 * Mocking Strategy:
 * - We dynamically generate an RSA-2048 keypair to mock `systemConfig`.
 * - We mock `graphqlConfig` to provide default options (issuer, audience, expiration).
 * - We mock `generateUUID` to ensure `jti` is predictably verifiable.
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as crypto from 'crypto';
import pino from 'pino';

// Generate a valid RSA key pair for testing purposes BEFORE importing the module under test
// This ensures that when the mocks are initialized, they have access to valid keys.
const { publicKey: testPublicKey, privateKey: testPrivateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// Mocking dependencies must happen before importing the actual functions
jest.mock('@framework/system/configuration', () => ({
  systemConfig: {
    jws: {
      privateKey: testPrivateKey,
      publicKey: testPublicKey,
    },
  },
}));

jest.mock('@framework/graphql/configuration', () => ({
  graphqlConfig: {
    jws: {
      issuer: 'test-global-issuer',
      audience: 'test-global-audience',
      expirationDate: '1h',
    },
  },
}));

jest.mock('@framework/helpers/uuid', () => ({
  generateUUID: jest.fn(() => 'predictable-uuid-1234'),
}));

// Now import the module to be tested
import { getJWKS, getJWTMetadata, signJWS, verifyJWS } from './jws';

describe('JWS Helper', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getJWKS()', () => {
    it('should generate a JWK set containing the mock public key', async () => {
      // HOW: Call getJWKS and inspect the returned array format.
      // WHY: To ensure the SPKI PEM public key from environment parses successfully into a JWK for verification.
      const jwks = await getJWKS();
      expect(jwks).toBeDefined();
      expect(jwks.keys).toBeInstanceOf(Array);
      expect(jwks.keys.length).toBe(1);

      const key = jwks.keys[0];
      expect(key).toHaveProperty('kty', 'RSA');
      expect(key).toHaveProperty('alg', 'RS256');
      expect(key).toHaveProperty('use', 'sig');
      expect(key).toHaveProperty('kid'); // Thumbprint must be generated
    });
  });

  describe('signJWS()', () => {
    it('should successfully sign a token with a payload', async () => {
      // HOW: Call signJWS with a basic payload.
      // WHY: Verifies the standard happy-path works and outputs a 3-part JWT.
      const payload = { userId: '123' };
      const token = await signJWS(payload);

      expect(typeof token).toBe('string');
      const parts = token.split('.');
      expect(parts.length).toBe(3); // Header, Payload, Signature
    });

    it('should apply default issuer and audience from config when not strictly provided', async () => {
      // HOW: Sign a token without overriding options, then extract metadata.
      // WHY: Ensures the helper falls back to `graphqlConfig` defaults.
      const token = await signJWS({ test: true });
      const decoded = getJWTMetadata(token);
      expect(decoded?.jti).toBe('predictable-uuid-1234');

      // Decoding actual payload to verify issuer/audience
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = JSON.parse(Buffer.from(base64, 'base64').toString());

      expect(jsonPayload.iss).toBe('test-global-issuer');
      expect(jsonPayload.aud).toBe('test-global-audience');
      expect(jsonPayload.jti).toBe('predictable-uuid-1234');
    });

    it('should override default issuer and audience if provided in options', async () => {
      // HOW: Pass explicit options to signJWS.
      // WHY: For different modules (e.g. cross-service vs user auth), custom scopes might be needed.
      const token = await signJWS(
        { test: true },
        {
          issuer: 'custom-issuer',
          audience: 'custom-audience',
        },
      );

      const verified = await verifyJWS(token, {
        issuer: 'custom-issuer',
        audience: 'custom-audience',
      });

      expect(verified).not.toBeNull();
      expect(verified?.payload.iss).toBe('custom-issuer');
      expect(verified?.payload.aud).toBe('custom-audience');
    });

    it('should successfully handle extremely large payloads (Stress Testing Payload Size)', async () => {
      // HOW: Generate an array of 10,000 items and embed it in the payload.
      // WHY: To guarantee the crypto signing phase does not exceed buffer lengths or fail silently for massive tokens.
      const largeData = Array.from({ length: 10000 }).map((_, i) => ({ id: i, value: `test-${i}` }));
      const payload = { largeData };

      const token = await signJWS(payload);
      expect(token.length).toBeGreaterThan(100000); // Should be a very bloated string

      const verified = await verifyJWS(token);
      expect(verified).not.toBeNull();
      expect(verified?.payload.largeData).toBeDefined();
    });
  });

  describe('verifyJWS()', () => {
    it('should successfully verify a valid natively signed token', async () => {
      // HOW: Sign a token then pass it to verifyJWS.
      // WHY: To ensure asymmetric signing (PKCS#8) and verifying (SPKI) are perfectly aligned.
      const payload = { test: 'valid' };
      const token = await signJWS(payload);

      const result = await verifyJWS(token);
      expect(result).not.toBeNull();
      expect(result?.payload.test).toBe('valid');
    });

    it('should return null and optionally log error when token is structurally malformed', async () => {
      // HOW: Pass a garbage string lacking JWT periods.
      // WHY: The application layer should safely receive `null` instead of throwing unhandled exceptions.
      const mockLogger = {
        error: jest.fn(),
        debug: jest.fn(),
      } as unknown as pino.Logger;
      const result = await verifyJWS('not-a-valid-jwt-structure', {}, mockLogger);

      expect(result).toBeNull();
      expect(mockLogger.error).toHaveBeenCalled();
      expect((mockLogger.error as jest.Mock).mock.calls[0][1]).toBe('JWS verification failed');
    });

    it('should return null when token has been tampered with (Invalid Signature)', async () => {
      // HOW: Modify the payload portion of a valid signed JWT.
      // WHY: To test that the cryptographic RSA signature validation securely rejects manipulation.
      const token = await signJWS({ score: 100 });
      const parts = token.split('.');

      // Tamper the payload: change score to 999
      const tamperedPayload = Buffer.from(JSON.stringify({ score: 999 })).toString('base64url');
      const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

      const mockLogger = {
        error: jest.fn(),
        debug: jest.fn(),
      } as unknown as pino.Logger;
      const result = await verifyJWS(tamperedToken, {}, mockLogger);

      expect(result).toBeNull();
      expect(mockLogger.error).toHaveBeenCalled();
    });

    it('should return null when audience claim does not match', async () => {
      // HOW: Sign with one audience, verify asserting another audience is expected.
      // WHY: Guarantee cross-service tokens cannot be used if hijacked for wrong boundaries.
      const token = await signJWS({ test: true }, { audience: 'service-a' });

      // Attempt verification enforcing 'service-b'
      const mockLogger = {
        error: jest.fn(),
        debug: jest.fn(),
      } as unknown as pino.Logger;
      const result = await verifyJWS(token, { audience: 'service-b' }, mockLogger);

      expect(result).toBeNull();
      expect(mockLogger.error).toHaveBeenCalled();
    });

    it('should return null when issuer claim does not match', async () => {
      // HOW: Sign with one issuer, verify asserting another issuer is expected.
      // WHY: To prevent accepting tokens signed by a different logical authority.
      const token = await signJWS({ test: true }, { issuer: 'auth-server-1' });

      const result = await verifyJWS(token, { issuer: 'auth-server-2' });
      expect(result).toBeNull();
    });
  });

  describe('getJWTMetadata()', () => {
    it('should decode a valid token and return its JTI and EXP without verifying signature', async () => {
      // HOW: Sign a token and feed it to getJWTMetadata.
      // WHY: This is heavily used to inspect tokens (e.g. for revocation checks) BEFORE paying the expensive crypto verification cost.
      const token = await signJWS({ sample: 'data' });

      const metadata = getJWTMetadata(token);
      expect(metadata).toBeDefined();
      expect(metadata?.jti).toBe('predictable-uuid-1234'); // From our uuid mock
      expect(metadata?.exp).toBeGreaterThan(0);
    });

    it('should return undefined for entirely invalid or un-decodable tokens', () => {
      // HOW: Feed garbage to decodeJwt wrapper.
      // WHY: Assure we don't throw an error upwards and break the request chain.
      const metadata = getJWTMetadata('total-garbage');
      expect(metadata).toBeUndefined();
    });
  });

  describe('Concurrency Stress Testing', () => {
    it('should successfully and accurately handle 1,000 concurrent sign and verify operations', async () => {
      // HOW: Fire 1000 signJWS promises simultaneously, then 1000 verifyJWS promises simultaneously.
      // WHY: The JWS helper caches the imported Key and JWKS implicitly. A sudden burst of requests
      // should leverage the cache cleanly without race conditions causing memory/crypto crashes.
      const iterations = 1000;

      // 1. Concurrent Signing
      const signPromises = Array.from({ length: iterations }).map((_, index) => signJWS({ concurrencyId: index }));

      const signedTokens = await Promise.all(signPromises);
      expect(signedTokens.length).toBe(iterations);

      // 2. Concurrent Verification
      const verifyPromises = signedTokens.map((token) => verifyJWS(token));
      const verifiedResults = await Promise.all(verifyPromises);

      // Assertions
      expect(verifiedResults.length).toBe(iterations);
      verifiedResults.forEach((result, index) => {
        expect(result).not.toBeNull();
        expect(result?.payload.concurrencyId).toBe(index);
      });
    });
  });
});
