/**
 * encode
 *
 * Encodes a JSON object (string:string) into a base64 string.
 *
 * HOW IT WORKS:
 * 1. Converts the object to a JSON string using JSON.stringify.
 * 2. Converts the JSON string to a Buffer using UTF-8 encoding.
 * 3. Encodes the Buffer to a base64 string.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Data Transport:** Base64 is a safe format for transporting binary or structured data in URI components or headers.
 * 2. **Standardization:** Uses Node.js native Buffer for performant and reliable base64 conversion.
 *
 * @param data - The object to be encoded, where all values are strings.
 * @returns The base64-encoded string representation of the object.
 */
export function encode(data: Record<string, string>): string {
  // Convert the object to a JSON string.
  const jsonString = JSON.stringify(data);
  // Convert the JSON string to a Buffer and then to a base64 string.
  return Buffer.from(jsonString, 'utf-8').toString('base64');
}

/**
 * decode
 *
 * Decodes a base64 string back into a JSON object (string:string).
 *
 * HOW IT WORKS:
 * 1. Converts the base64 string to a Buffer.
 * 2. Converts the Buffer to a UTF-8 string.
 * 3. Parses the UTF-8 string as JSON.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Inverse Compatibility:** Directly reverses the 'encode' process to ensure data integrity.
 * 2. **Type Safety:** Returns a typed Record to ensure consumed logic can rely on the data structure.
 *
 * @param base64 - The encoded base64 string.
 * @returns The decoded JSON object.
 */
export function decode(base64: string): Record<string, string> {
  // Convert the base64 string back to a UTF-8 JSON string.
  const jsonString = Buffer.from(base64, 'base64').toString('utf-8');
  // Parse the JSON string back into an object.
  return JSON.parse(jsonString);
}
