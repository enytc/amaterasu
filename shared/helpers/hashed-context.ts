// Module imports
import * as crypto from 'node:crypto'; // Node.js crypto module for hashing.

// Application imports
import { generateUUID } from '@framework/helpers/uuid'; // Helper for generating unique identifiers.

/**
 * generateHashedContext Helper
 *
 * HOW IT WORKS:
 * Combines a userId, walletId, and a fresh UUID into a single string,
 * then hashes it using the SHA-256 algorithm to create a unique,
 * deterministic (per call), and secure context string.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security:** Using SHA-256 ensures the resulting string is one-way and irreversible.
 * 2. **Uniqueness:** Including a UUID guarantees that even for the same user and wallet,
 *    each generated context will be unique.
 * 3. **Consistency:** Centralizing this logic ensures all parts of the application
 *    generate these contexts in the same format.
 *
 * @param userId The unique identifier of the user.
 * @param walletId The unique identifier of the wallet.
 * @returns A hex-encoded SHA-256 string.
 */
export const generateHashedContext = (userId: string, walletId: string): string => {
  // 1. Create the raw input string: userId-walletId-uuid
  const rawInput = `${userId}-${walletId}-${generateUUID()}`;

  // 2. Create the SHA-256 hash
  return crypto.createHash('sha256').update(rawInput).digest('hex');
};
