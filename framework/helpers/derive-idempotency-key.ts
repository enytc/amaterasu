// Module imports
import { hash } from 'crypto'; // Import the built-in 'crypto' module for high-speed SHA-256 generation.

/**
 * deriveIdempotencyKey Helper
 *
 * Generates a unique, deterministic fingerprint for a JSON payload.
 *
 * HOW IT WORKS:
 * 1. Takes a JavaScript object (input payload).
 * 2. Serializes it to a minified JSON string.
 * 3. Encodes the string to Base64 (to ensure binary safety across different environments).
 * 4. Performs a SHA-256 hash on the result.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Determinism:** The same input payload will ALWAYS result in the same key, which is the heart of idempotency.
 * 2. **Performance:** Uses Node's native `hash` function and `Buffer` for maximum throughput on a single thread.
 * 3. **Collision Resistance:** SHA-256 provides a practically zero probability of two different payloads generating the same key (Birthday paradox safety).
 *
 * @param data - The request object (Record) to be hashed.
 * @returns A 64-character hexadecimal SHA-256 hash.
 */
export const deriveIdempotencyKey = (data: Record<string, any>): string => {
  // Convert the object to a standard JSON string.
  // WHY: Provides a consistent string representation for hashing.
  const jsonString = JSON.stringify(data);

  // Encode to Base64.
  // WHY: Prepares the string as a stable buffer for the hashing algorithm.
  const base64String = Buffer.from(jsonString).toString('base64');

  // Generate the final SHA-256 fingerprint in hexadecimal format.
  // WHY: The hexadecimal string is easy to store and query in Redis or Databases.
  const idempotencyKey = hash('sha256', base64String, 'hex');

  // Return the unique identifier.
  return idempotencyKey;
};
