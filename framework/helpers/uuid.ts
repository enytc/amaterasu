// Module imports
import { v7 as uuidv7, validate as validateUuid } from 'uuid';

/**
 * Generate a random UUID v7 string
 *
 * @returns {string} The generated UUID
 */
export const generateUUID = (): string => {
  return uuidv7();
};

/**
 * Validate if a string is a valid UUID
 *
 * @param uuid The string to validate
 * @returns {boolean} True if valid, otherwise false
 */
export const validateUUID = (uuid: string): boolean => {
  return validateUuid(uuid);
};
