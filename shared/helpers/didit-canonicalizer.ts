// Module imports: None required.

/**
 * shortenFloats
 *
 * Recursively sanitizes numeric values to match the Didit signature standard.
 *
 * HOW IT WORKS:
 * 1. Deep-traverses objects and arrays.
 * 2. Identifies 'whole number' floats (e.g., 10.0) and truncates them to integers (10).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * Didit's V2 signature calculation processes numbers as integers if they have no decimal part.
 * This helper ensures our local payload exactly matches the server-side expectation.
 */
export function shortenFloats(data: unknown): unknown {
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
 * sortKeys
 *
 * Alphabetically normalizes object keys for deterministic serialization.
 *
 * HOW IT WORKS:
 * Recursively sorts keys of all objects in the tree.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * JSON stringification is non-deterministic regarding key order. To generate a
 * valid signature, the raw string must be identical on both client and server.
 */
export function sortKeys(obj: unknown): unknown {
  if (Array.isArray(obj)) {
    return obj.map(sortKeys);
  } else if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj as Record<string, unknown>)
      .sort()
      .reduce((result: Record<string, unknown>, key) => {
        result[key] = sortKeys((obj as Record<string, unknown>)[key]);
        return result;
      }, {});
  }
  return obj;
}

/**
 * canonicalizeDiditBody
 *
 * Orchestration helper to produce a "Didit-safe" JSON payload.
 *
 * HOW IT WORKS:
 * 1. Shortens floats.
 * 2. Sorts keys.
 * 3. Stringifies the result.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * Provides a single, battle-tested entry point for ID-provider payload normalization.
 */
export function canonicalizeDiditBody(body: unknown): string {
  const processedData = shortenFloats(body);
  const sortedData = sortKeys(processedData);
  return JSON.stringify(sortedData);
}
