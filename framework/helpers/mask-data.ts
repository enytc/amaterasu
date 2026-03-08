/**
 * SENSITIVE_KEYS Constant
 *
 * Dictionary of field names that likely contain PII (Personally Identifiable Information) or credentials.
 * WHY: Provides a centralized, modifiable list for compliance (GDPR/LGPD).
 */
const SENSITIVE_KEYS = [
  'password',
  'token',
  'secret',
  'accesskey',
  'recoverykey',
  'encryptioncontext',
  'authorization',
  'api_key',
  'apikey',
  'passcode',
  'cvv',
  'cardnumber',
  'document',
  'ssn',
  'jwt',
];

/**
 * isSensitiveKey Helper
 *
 * Uses heuristic matching to detect sensitive fields.
 *
 * HOW IT WORKS:
 * 1. Normalizes the key to lowercase and removes non-alphanumeric characters.
 * 2. Checks if the key contains any of the known sensitive substrings.
 *
 * WHY: Developers might use variations like 'user_password' or 'apiToken'; this fuzzy matching captures them all.
 */
const isSensitiveKey = (key: string): boolean => {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SENSITIVE_KEYS.some((sensitive) => normalizedKey.includes(sensitive));
};

/**
 * maskData Utility
 *
 * Recursively redacts sensitive values from any data structure.
 *
 * HOW IT WORKS:
 * 1. Recursively traverses arrays and objects.
 * 2. If a key is identified as sensitive, its value is replaced with '*** MASKED ***'.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security-by-Default:** Essential for preventing sensitive data from ending up in logs (Pino) or Sentry reports.
 * 2. **Safety:** Works on raw 'any' inputs to allow for maximum flexibility in logging broad contexts.
 *
 * @param data The input data (primitives, objects, or arrays).
 * @returns A safe, redacted copy of the data.
 */
export const maskData = (data: any): any => {
  // Return null/undefined as-is.
  if (data === null || data === undefined) {
    return data;
  }

  // Handle arrays.
  if (Array.isArray(data)) {
    return data.map((item) => maskData(item));
  }

  // Handle objects.
  if (typeof data === 'object') {
    const maskedObj: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (isSensitiveKey(key)) {
        // Redaction happens here.
        maskedObj[key] = '*** MASKED ***';
      } else {
        // Recurse for nested objects.
        maskedObj[key] = maskData(value);
      }
    }
    return maskedObj;
  }

  // Return primitives (string, number, boolean) unchanged.
  return data;
};
