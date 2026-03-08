/**
 * Didit Canonicalizer Helper
 *
 * HOW IT WORKS:
 * 1. `shortenFloats`: Recursively converts whole number floats (e.g., 1.0) into integers (1)
 *    to match Didit's signature calculation logic.
 * 2. `sortKeys`: Recursively sorts object keys alphabetically to ensure consistent JSON stringification.
 * 3. `canonicalizeDiditBody`: Orchestrates both processes to produce a deterministic JSON string.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Signature Consistency:** Didit's V2 signature is calculated on a specific JSON format
 *    that handles numbers and key order strictly.
 * 2. **Unicode Safety:** `JSON.stringify` naturally handles unescaped Unicode (e.g., "José"),
 *    which is required for this provider.
 */

/**
 * Process floats to match Didit server-side behavior.
 * Converts float values that are whole numbers to integers.
 *
 * @param data The data object or array.
 * @returns The transformed data.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function shortenFloats(data: any): any {
  if (Array.isArray(data)) {
    return data.map(shortenFloats);
  } else if (data !== null && typeof data === 'object') {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, shortenFloats(value)]));
  } else if (typeof data === 'number' && !Number.isInteger(data) && data % 1 === 0) {
    return Math.trunc(data);
  }
  return data;
}

/**
 * Sorts object keys recursively.
 *
 * @param obj The object to sort.
 * @returns The sorted object.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function sortKeys(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map(sortKeys);
  } else if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj)
      .sort()
      .reduce((result: Record<string, any>, key) => {
        result[key] = sortKeys(obj[key]);
        return result;
      }, {});
  }
  return obj;
}

/**
 * Produces a canonical JSON string for Didit V2 signature verification.
 *
 * @param body The JSON body object.
 * @returns The canonicalized JSON string.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function canonicalizeDiditBody(body: any): string {
  const processedData = shortenFloats(body);
  const sortedData = sortKeys(processedData);
  return JSON.stringify(sortedData);
}
