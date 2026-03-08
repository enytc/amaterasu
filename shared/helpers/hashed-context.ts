// Module imports
import * as crypto from 'node:crypto'; // Native high-performance cryptography module for secure hashing.

// Application imports
import { generateUUID } from '@framework/helpers/uuid'; // Utility to ensure high-entropy uniqueness in every call.

/**
 * generateHashedContext
 *
 * Generates a high-entropy, cryptographically secure correlation string.
 *
 * HOW IT WORKS:
 * 1. Aggregates the business identifiers (userId, walletId) with a fresh, random UUID.
 * 2. Computes the SHA-256 Digest of the combined string.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Idempotency:** The combination of IDs and a UUID creates a unique "fingerprint" for a specific transaction attempt.
 * 2. **Security:** SHA-256 is used to generate a fixed-length string that is difficult to reverse, protecting the underlying ID structure in external logs.
 * 3. **Observability:** Serves as a searchable identifier across different service boundaries.
 */
export const generateHashedContext = (userId: string, walletId: string): string => {
  // Aggregate data into a raw input string.
  const rawInput: string = `${userId}-${walletId}-${generateUUID()}`;

  // Generate and return the hex-encoded hash.
  return crypto.createHash('sha256').update(rawInput).digest('hex');
};
