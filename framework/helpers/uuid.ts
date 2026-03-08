// Module imports
import { v7 as uuidv7, validate as validateUuid } from 'uuid'; // Import UUID v7 for time-sortable, k-sortable unique identifiers.

/**
 * generateUUID Helper
 *
 * Generates a globally unique identifier using the v7 standard.
 *
 * WHY UUID V7?
 * 1. **Database Performance:** unlike v4 (random), v7 is time-ordered. This significantly improves B-Tree indexing performance in Postgres/CockroachDB by reducing "page splits".
 * 2. **Traceability:** The timestamp is embedded in the ID, allowing for rough temporal sorting without a separate 'created_at' column if needed.
 *
 * @returns {string} The generated 36-character UUIDv7 string.
 */
export const generateUUID = (): string => {
  return uuidv7();
};

/**
 * validateUUID Helper
 *
 * Verifies if a given string adheres to any valid UUID format.
 *
 * WHY: Essential for input validation (Zod) and preventing SQL injection or malformed lookups.
 *
 * @param uuid The input string to test.
 * @returns {boolean} True if the structure is valid.
 */
export const validateUUID = (uuid: string): boolean => {
  return validateUuid(uuid);
};
