// Module imports
import { Buffer } from 'node:buffer';

/**
 * SENSITIVE_PATTERN Constant
 *
 * Highly optimized RegExp for detecting field names that likely contain PII or credentials.
 * WHY: Regex compilation is significantly faster than O(N) array iteration with .some() and .includes().
 */
const SENSITIVE_PATTERN =
  /password|token|secret|accesskey|recoverykey|encryptioncontext|authorization|apikey|passcode|cvv|cardnumber|document|ssn|jwt|sessionid|cookie|signature|credential|pin|privatekey|bearer|xapikey|auth|email|avatarurl|documentnumber|pushtoken|toslink|signedagreementid|paymentprovidercustomerid/;

/**
 * isSensitiveKey Helper
 *
 * Uses heuristic matching to detect sensitive fields.
 *
 * HOW IT WORKS:
 * 1. Normalizes the key to lowercase and removes non-alphanumeric characters.
 * 2. Checks if the key matches the pre-compiled regex pattern.
 *
 * WHY: Developers might use variations like 'user_password', 'api_key', or 'x-api-key'; this fuzzy matching captures them all safely.
 */
const isSensitiveKey = (key: string | symbol): boolean => {
  if (!key) return false;
  // HOW: Convert symbols to strings, and strip down to base alphanumeric representation.
  const normalizedKey = String(key)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return SENSITIVE_PATTERN.test(normalizedKey);
};

/**
 * maskData Utility
 *
 * Recursively redacts sensitive values from any data structure.
 *
 * HOW IT WORKS:
 * 1. Recursively traverses arrays and objects (including Maps, Sets, and Errors).
 * 2. If a key is identified as sensitive, its value is replaced with '*** MASKED ***'.
 * 3. Uses a WeakSet to track visited objects and prevent infinite recursion (Circular Dependency loops).
 * 4. Implements a strict depth limit to prevent 'Maximum call stack size exceeded' on massive JSON payloads.
 * 5. Short-circuits non-serializable or heavy objects (Buffers, Dates, RegExps) to prevent CPU spikes and log corruption.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security-by-Default:** Essential for preventing sensitive data from ending up in logs (Pino) or Sentry reports.
 * 2. **Hyper-Scale Reliability:** Prevents Node.js V8 crashes from malicious payloads containing circular references or massive Buffers.
 * 3. **Type Preservation:** Native objects like Date are returned as-is so Pino can correctly serialize them into timestamps.
 *
 * @param data The input data (primitives, objects, or arrays).
 * @param seen Internal tracking set for circular references. Do not provide manually.
 * @param depth Internal tracking integer for recursion depth. Do not provide manually.
 * @returns A safe, redacted copy of the data.
 */
export const maskData = (data: any, seen: WeakSet<object> = new WeakSet(), depth: number = 0): any => {
  // Base case: Return null/undefined as-is.
  if (data === null || data === undefined) {
    return data;
  }

  // Base case: Primitive types are inherently safe, return as-is.
  if (typeof data !== 'object') {
    // Avoid logging large function bodies or breaking serializers.
    if (typeof data === 'function') {
      return '[FUNCTION]';
    }
    return data;
  }

  // Security Guard: Prevent extremely deep JSON payloads from causing stack overflow attacks (DoS).
  if (depth > 20) {
    return '[TRUNCATED_MAX_DEPTH]';
  }

  // Security Guard: Prevent Circular Reference infinite loops (e.g., Error objects that reference themselves).
  if (seen.has(data)) {
    return '[CIRCULAR_REFERENCE]';
  }

  seen.add(data);

  // Fast-path: Protect Dates and Regular Expressions from being destructured into empty objects {}.
  if (data instanceof Date || data instanceof RegExp) {
    return data;
  }

  // Fast-path: Protect binary buffers from causing massive CPU spikes during Object.entries iteration.
  if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
    return '[BUFFER]';
  }

  // Safely handle JavaScript Error objects (often passed to loggers).
  if (data instanceof Error) {
    const maskedError: Record<string | symbol, any> = {
      name: data.name,
      message: data.message,
      stack: data.stack,
    };

    // Safely copy custom properties attached to the Error object (like Axios config errors or internal Prisma contexts).
    // Uses Reflect.ownKeys to reliably capture both string properties and non-enumerable Symbols.
    const keys = Reflect.ownKeys(data);
    for (const key of keys) {
      if (key !== 'name' && key !== 'message' && key !== 'stack') {
        if (isSensitiveKey(key)) {
          maskedError[key as string] = '*** MASKED ***';
        } else {
          maskedError[key as string] = maskData((data as any)[key], seen, depth + 1);
        }
      }
    }
    return maskedError;
  }

  // Handle arrays gracefully.
  if (Array.isArray(data)) {
    return data.map((item) => maskData(item, seen, depth + 1));
  }

  // Handle Maps gracefully.
  if (data instanceof Map) {
    const maskedMap = new Map();
    for (const [key, value] of data.entries()) {
      if (isSensitiveKey(key)) {
        maskedMap.set(key, '*** MASKED ***');
      } else {
        maskedMap.set(key, maskData(value, seen, depth + 1));
      }
    }
    return maskedMap;
  }

  // Handle Sets gracefully.
  // Note: Sets don't have "keys" in the object sense, but we mask the values recursively to protect complex structures inside the Set.
  if (data instanceof Set) {
    const maskedSet = new Set();
    for (const item of data.values()) {
      maskedSet.add(maskData(item, seen, depth + 1));
    }
    return maskedSet;
  }

  // Handle standard JSON objects and classes.
  const maskedObj: Record<string | symbol, any> = {};
  // Reflect.ownKeys ensures we capture non-enumerable properties and Symbols that Object.entries misses.
  const objKeys = Reflect.ownKeys(data);

  for (const key of objKeys) {
    if (isSensitiveKey(key)) {
      // Redaction happens here.
      maskedObj[key as string] = '*** MASKED ***';
    } else {
      // Recurse for nested objects.
      maskedObj[key as string] = maskData((data as any)[key], seen, depth + 1);
    }
  }

  return maskedObj;
};
