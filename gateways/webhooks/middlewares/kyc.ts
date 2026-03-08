// Application imports
import { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { canonicalizeDiditBody } from '@shared/helpers/didit-canonicalizer'; // WHY: Ensures deterministic JSON strings for V2 signatures.
import { diditConfig } from '@shared/providers/didit/configuration'; // External KYC provider credentials.

// Module imports
import { maskData } from '@framework/helpers/mask-data'; // WHY: Prevents PII leaks in security logs.
import { createHmac, timingSafeEqual } from 'crypto'; // Node.js native crypto for secure signature verification.
import { Context as RequestContext } from 'hono'; // HTTP framework context.
import { HTTPException } from 'hono/http-exception'; // Standardized HTTP error handling.

/**
 * KYCMiddleware
 *
 * HOW IT WORKS:
 * 1. Validates the presence of 'X-Timestamp' and security headers.
 * 2. Enforces a strict 5-minute freshness window for the 'X-Timestamp' to prevent replay attacks.
 * 3. Supports two verification methods as per Didit's documentation:
 *    - **X-Signature-V2 (Recommended):** Uses HMCA-SHA256 on a canonical JSON body (sorted keys, shortened floats).
 *    - **X-Signature-Simple (Fallback):** Uses HMAC-SHA256 on a concatenated string of core fields.
 * 4. Extracts the raw request body once to ensure cryptographic integrity.
 * 5. Employs constant-time comparison (timingSafeEqual) to verify signatures.
 * 6. Parses the validated payload and stores it in the Hono context for the downstream route handler.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Zero-Trust Validation:** No processing occurs before the request's origin and integrity are verified.
 * 2. **Canonical Integrity:** V2 verification requires a deterministic JSON string structure, regardless of wire format.
 * 3. **Resilience:** Supporting both signature versions ensures compatibility with different types of events from the provider.
 * 4. **Timing Attack Resistance:** Constant-time comparison is used to mitigate side-channel leaks.
 */
export default async function KYCMiddleware(context: Context, requestContext: RequestContext, next: () => Promise<void>): Promise<void> {
  const signatureV2 = requestContext.req.header('X-Signature-V2');
  const signatureSimple = requestContext.req.header('X-Signature-Simple');
  const timestamp = requestContext.req.header('X-Timestamp');

  // 1. Configuration Check.
  const secret = diditConfig.webhookSecret;
  if (!secret) {
    // WHY: Immediate fatal log if secrets are missing to alert SRE/DevOps.
    context.logger.fatal('DIDIT_WEBHOOK_SECRET is not configured. Webhook processing is disabled for security.');
    throw new HTTPException(500, { message: 'Internal Server Error: Security configuration missing' });
  }

  // 2. Header Validation.
  if (!timestamp || (!signatureV2 && !signatureSimple)) {
    // WHY: Rejects unauthenticated traffic early to save resources.
    context.logger.warn({ hasSignatureV2: !!signatureV2, hasSignatureSimple: !!signatureSimple, hasTimestamp: !!timestamp }, 'Webhook rejected: Missing security headers');
    throw new HTTPException(401, { message: 'Unauthorized: Missing security headers' });
  }

  // 3. Raw Body Extraction.
  const rawBody = await requestContext.req.text();
  if (!rawBody) {
    context.logger.warn('Webhook rejected: Empty request body');
    throw new HTTPException(400, { message: 'Bad Request: Empty body' });
  }

  // 4. Freshness Check.
  const webhookTimestampHeader = parseInt(timestamp, 10);
  const currentTimestamp = Math.floor(Date.now() / 1000);

  // WHY: Mitigates replay attacks by enforcing a strict 300s temporal window.
  if (isNaN(webhookTimestampHeader) || Math.abs(currentTimestamp - webhookTimestampHeader) > 300) {
    context.logger.warn({ webhookTimestampHeader, currentTimestamp }, 'Webhook rejected: Timestamp expired or invalid');
    throw new HTTPException(401, { message: 'Unauthorized: Timestamp expired' });
  }

  // 5. Parse JSON for processing.
  let jsonBody: any;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch (error) {
    // WHY: Ensures the payload is valid JSON before attempting cryptographic hashing.
    context.logger.error({ error }, 'Webhook rejected: Malformed JSON');
    throw new HTTPException(400, { message: 'Bad Request: Invalid JSON' });
  }

  let verified = false;

  // 6. Signature Verification V2 (Recommended).
  if (signatureV2) {
    // HOW: Canonicalize body: sort keys recursively and shorten whole floats to match Didit implementation.
    const canonicalJson = canonicalizeDiditBody(jsonBody);
    const expectedSignature = createHmac('sha256', secret).update(canonicalJson, 'utf8').digest('hex');

    if (verifySignature(signatureV2, expectedSignature)) {
      context.logger.info({ timestamp }, 'Webhook verified via X-Signature-V2');
      verified = true;
    }
  }

  // 7. Fallback: Signature Verification Simple.
  if (!verified && signatureSimple) {
    // HOW: Concatenates core fields with colons to maintain legacy support.
    const canonicalString = [timestamp, jsonBody.session_id || '', jsonBody.status || '', jsonBody.webhook_type || ''].join(':');

    const expectedSignature = createHmac('sha256', secret).update(canonicalString, 'utf8').digest('hex');

    if (verifySignature(signatureSimple, expectedSignature)) {
      context.logger.info({ timestamp }, 'Webhook verified via X-Signature-Simple');
      verified = true;
    }
  }

  // 8. Final Verdict.
  if (!verified) {
    context.logger.warn({ timestamp }, 'Webhook rejected: Signature mismatch');
    context.logger.debug(
      {
        receivedV2: signatureV2,
        receivedSimple: signatureSimple,
        body: maskData(jsonBody),
      },
      'Detailed signature mismatch data',
    );
    throw new HTTPException(401, { message: 'Unauthorized: Invalid signature' });
  }

  // 9. Store for route handler.
  requestContext.set('webhookBody', jsonBody);

  await next();
}

/**
 * Constant-time signature comparison helper.
 *
 * @param received Hex string signature from header.
 * @param expected Hex string signature calculated locally.
 * @returns True if signatures match.
 */
function verifySignature(received: string, expected: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(received)) return false;

  const receivedBuffer = Buffer.from(received, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');

  if (receivedBuffer.length !== expectedBuffer.length) return false;

  return timingSafeEqual(receivedBuffer, expectedBuffer);
}
