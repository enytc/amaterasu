// Import the 'hash' function from the built-in 'crypto' module to perform cryptographic hashing operations
import { hash } from 'crypto';

/**
 * Derives a unique idempotency key from a JSON object by performing an optimized serialization,
 * encoding the result to Base64, and finally generating a SHA-256 hash.
 *
 * This helper is designed for high-performance scenarios where consistent request identification is required.
 *
 * @param data - The JSON object (Record) to be processed into an idempotency key.
 * @returns A hexadecimal string representing the SHA-256 hash of the Base64-encoded JSON.
 */
export const deriveIdempotencyKey = (data: Record<string, any>): string => {
  // Transform the input object into a minified JSON string using the built-in, highly optimized serialization method
  const jsonString = JSON.stringify(data);

  // Convert the serialized JSON string into a Base64 representation using Buffer for efficient binary-to-text encoding
  const base64String = Buffer.from(jsonString).toString('base64');

  // Generate a SHA-256 hash of the Base64 string in a single operation for maximum efficiency in Node.js 22+
  const idempotencyKey = hash('sha256', base64String, 'hex');

  // Return the final hexadecimal hash string to be used as a unique identifier for the operation
  return idempotencyKey;
};
