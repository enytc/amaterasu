/**
 * @file mask-data.ts
 * @description Helper to mask sensitive data in logs to prevent accidental leakage of PII or credentials.
 */

/**
 * List of keys that are considered sensitive and should be masked.
 * Uses exact match or substring match depending on implementation.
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
 * Checks if a key is considered sensitive.
 */
const isSensitiveKey = (key: string): boolean => {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SENSITIVE_KEYS.some((sensitive) => normalizedKey.includes(sensitive));
};

/**
 * Recursively masks sensitive fields in an object.
 *
 * @param data The object or value to mask.
 * @returns A new object with sensitive fields masked.
 */
export const maskData = (data: any): any => {
  if (data === null || data === undefined) {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map((item) => maskData(item));
  }

  if (typeof data === 'object') {
    const maskedObj: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (isSensitiveKey(key)) {
        maskedObj[key] = '*** MASKED ***';
      } else {
        maskedObj[key] = maskData(value);
      }
    }
    return maskedObj;
  }

  return data;
};
