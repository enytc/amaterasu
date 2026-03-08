/**
 * Unit Tests for JWS Helper
 *
 * This test suite comprehensively covers the `signJWS`, `verifyJWS`, `getJWKS`,
 * and `getJWTMetadata` functions.
 *
 * HOW IT WORKS:
 * 1. Stubs the environment configuration using Jest mocks.
 * 2. Generates dummy RSA key pairs for cryptographic isolation.
 * 3. Asserts on both the happy path (valid signatures) and security edge cases (tampering/audience mismatch).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security Assurance:** Authentication is a tier-0 component. These tests ensure that changes to 'jose' or the framework don't introduce vulnerabilities.
 * 2. **Performance Validation:** Includes a stress test to ensure concurrent cache access doesn't cause race conditions.
 */

// Module imports
import { beforeEach, describe, expect, it, jest } from '@jest/globals'; // Import Jest globals for BDD-style testing.
import * as crypto from 'crypto'; // Import crypto for on-the-fly key generation.
import pino from 'pino'; // Import pino types for logger mocking.

// Generate a valid RSA key pair for testing purposes to avoid dependencies on real environment secrets.
const { publicKey: testPublicKey, privateKey: testPrivateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// Mocking dependencies to isolate the JWS helper from the actual file system and global config.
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
  generateUUID: jest.fn(() => 'predictable-uuid-1234'), // Mocking UUID ensures snapshots/assertions are deterministic.
}));

// Now import the module to be tested.
import { getJWKS, getJWTMetadata, signJWS, verifyJWS } from './jws';

describe('JWS Helper', () => {
  // Clear mocks between tests to prevent state leakage (e.g. call counts).
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getJWKS()', () => {
    it('should generate a JWK set containing the mock public key', async () => {
      // WHY: Verifies the conversion from PEM (SPKI) to JWK (JSON) is compliant.
      const jwks = await getJWKS();
      expect(jwks).not.toBeNull();
      expect(jwks.keys).toBeInstanceOf(Array);
      expect(jwks.keys.length).toBe(1);

      const key = jwks.keys[0];
      expect(key).toHaveProperty('kty', 'RSA');
      expect(key).toHaveProperty('alg', 'RS256');
      expect(key).toHaveProperty('use', 'sig');
      expect(key).toHaveProperty('kid'); // Thumbprint must be present for standard verifiers.
    });
  });

  describe('signJWS()', () => {
    it('should successfully sign a token with a payload', async () => {
      // WHY: Standard smoke test for the primary signing function.
      const payload = { userId: '123' };
      const token = await signJWS(payload);

      expect(typeof token).toBe('string');
      const parts = token.split('.');
      expect(parts.length).toBe(3); // JWT structure: Header.Payload.Signature
    });

    it('should apply default issuer and audience from config when not strictly provided', async () => {
      // WHY: Verifies the configuration fallback logic works as intended.
      const token = await signJWS({ test: true });
      const decoded = getJWTMetadata(token);
      expect(decoded?.jti).toBe('predictable-uuid-1234');

      // Manual base64 decoding for claim verification.
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = JSON.parse(Buffer.from(base64, 'base64').toString());

      expect(jsonPayload.iss).toBe('test-global-issuer');
      expect(jsonPayload.aud).toBe('test-global-audience');
      expect(jsonPayload.jti).toBe('predictable-uuid-1234');
    });

    it('should override default issuer and audience if provided in options', async () => {
      // WHY: Ensures multitenancy or specific service-to-service auth is possible.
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
      // WHY: Validates CPU/Memory overhead for complex tokens.
      const largeData = Array.from({ length: 10000 }).map((_, i) => ({ id: i, value: `test-${i}` }));
      const payload = { largeData };

      const token = await signJWS(payload);
      expect(token.length).toBeGreaterThan(100000); // 100KB+ token

      const verified = await verifyJWS(token);
      expect(verified).not.toBeNull();
      expect(verified?.payload.largeData).toBeDefined();
    });
  });

  describe('verifyJWS()', () => {
    it('should successfully verify a valid natively signed token', async () => {
      // WHY: End-to-end verification of the internal crypto loop.
      const payload = { test: 'valid' };
      const token = await signJWS(payload);

      const result = await verifyJWS(token);
      expect(result).not.toBeNull();
      expect(result?.payload.test).toBe('valid');
    });

    it('should return null and optionally log error when token is structurally malformed', async () => {
      // WHY: Ensures graceful failure for garbage input.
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
      // WHY: THE MOST CRITICAL SECURITY TEST. Signature tampering must always fail.
      const token = await signJWS({ score: 100 });
      const parts = token.split('.');

      // Tamper the payload: change score value while keeping original header/signature.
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
      // WHY: Prevents token redirection attacks.
      const token = await signJWS({ test: true }, { audience: 'service-a' });

      const mockLogger = {
        error: jest.fn(),
        debug: jest.fn(),
      } as unknown as pino.Logger;
      const result = await verifyJWS(token, { audience: 'service-b' }, mockLogger);

      expect(result).toBeNull();
      expect(mockLogger.error).toHaveBeenCalled();
    });

    it('should return null when issuer claim does not match', async () => {
      // WHY: Prevents spoofed issuer attacks.
      const token = await signJWS({ test: true }, { issuer: 'auth-server-1' });

      const result = await verifyJWS(token, { issuer: 'auth-server-2' });
      expect(result).toBeNull();
    });
  });

  describe('getJWTMetadata()', () => {
    it('should decode a valid token and return its JTI and EXP without verifying signature', async () => {
      // WHY: Fast inspection for rate-limiting/revocation.
      const token = await signJWS({ sample: 'data' });

      const metadata = getJWTMetadata(token);
      expect(metadata).toBeDefined();
      expect(metadata?.jti).toBe('predictable-uuid-1234');
      expect(metadata?.exp).toBeGreaterThan(0);
    });

    it('should return undefined for entirely invalid or un-decodable tokens', () => {
      const metadata = getJWTMetadata('total-garbage');
      expect(metadata).toBeUndefined();
    });
  });

  describe('Concurrency Stress Testing', () => {
    it('should successfully and accurately handle 1,000 concurrent sign and verify operations', async () => {
      // WHY: Ensures the memory cache used for Keys/JWKS is thread-safe and performant in Node.js.
      const iterations = 1000;

      // 1. Concurrent Signing burst.
      const signPromises = Array.from({ length: iterations }).map((_, index) => signJWS({ concurrencyId: index }));

      const signedTokens = await Promise.all(signPromises);
      expect(signedTokens.length).toBe(iterations);

      // 2. Concurrent Verification burst.
      const verifyPromises = signedTokens.map((token) => verifyJWS(token));
      const verifiedResults = await Promise.all(verifyPromises);

      // Verify all results are valid and correctly indexed.
      expect(verifiedResults.length).toBe(iterations);
      verifiedResults.forEach((result, index) => {
        expect(result).not.toBeNull();
        expect(result?.payload.concurrencyId).toBe(index);
      });
    });
  });
});
