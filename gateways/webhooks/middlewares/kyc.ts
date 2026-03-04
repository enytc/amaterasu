// Application imports
import { Context } from '@framework/interfaces/context'; // Application context.
import { diditConfig } from '@shared/providers/didit/configuration'; // Local Didit configuration.

// Module imports
import { Context as RequestContext } from 'hono'; // Hono request context.
import { HTTPException } from 'hono/http-exception'; // Hono HTTP exceptions.
import { createHmac, timingSafeEqual } from 'crypto'; // Node.js crypto for HMAC and constant-time comparison.
import { maskData } from '@framework/helpers/mask-data'; // Data masking helper.

/**
 * KYCMiddleware
 *
 * HOW IT WORKS:
 * 1. Validates the presence of 'X-Signature-V2' and 'X-Timestamp' headers.
 * 2. Enforces a strict 5-minute freshness window for the 'X-Timestamp' to prevent replay attacks.
 * 3. Extracts the raw request body once to ensure cryptographic integrity (no re-stringification).
 * 4. Computes a local HMAC-SHA256 signature using the shared 'DIDIT_WEBHOOK_SECRET'.
 * 5. Employs constant-time comparison (timingSafeEqual) to verify the signature, mitigating timing attacks.
 * 6. Parses the validated payload and stores it in the Hono context for the downstream route handler.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Zero-Trust Validation:** No processing occurs before the request's origin and integrity are verified.
 * 2. **Security Hardening:** Buffer-based constant-time comparison is used to ensure resilience against side-channel attacks.
 * 3. **Stream Management:** By reading 'req.text()' once in the middleware, we avoid stream consumption issues in the route.
 * 4. **Auditability:** Warning logs are generated for every failed verification attempt to aid in security monitoring.
 */
export default async function KYCMiddleware(context: Context, requestContext: RequestContext, next: () => Promise<void>): Promise<void> {
  const signature = requestContext.req.header('X-Signature-V2');
  const timestamp = requestContext.req.header('X-Timestamp');

  // 1. Configuration Check: Ensure the secret is available.
  const secret = diditConfig.webhookSecret;
  if (!secret) {
    context.logger.fatal('DIDIT_WEBHOOK_SECRET is not configured. Webhook processing is disabled for security.');
    throw new HTTPException(500, { message: 'Internal Server Error: Security configuration missing' });
  }

  // 2. Header Validation: Ensure required security headers are present.
  if (!signature || !timestamp) {
    context.logger.warn({ hasSignature: !!signature, hasTimestamp: !!timestamp }, 'Webhook rejected: Missing security headers');
    throw new HTTPException(401, { message: 'Unauthorized: Missing security headers' });
  }

  // 3. Raw Body Extraction: Essential for accurate signature verification.
  const rawBody = await requestContext.req.text();
  if (!rawBody) {
    context.logger.warn('Webhook rejected: Empty request body');
    throw new HTTPException(400, { message: 'Bad Request: Empty body' });
  }

  // 4. Freshness Check: Mitigate replay attacks by enforcing a 300s window.
  const webhookTimestamp = parseInt(timestamp, 10);
  const currentTimestamp = Math.floor(Date.now() / 1000);

  if (isNaN(webhookTimestamp) || Math.abs(currentTimestamp - webhookTimestamp) > 300) {
    context.logger.warn({ webhookTimestamp, currentTimestamp }, 'Webhook rejected: Timestamp expired or invalid');
    throw new HTTPException(401, { message: 'Unauthorized: Timestamp expired' });
  }

  // 5. Signature Format Validation: Ensure it is strictly a 64-character hex string.
  // This prevents Buffer.from() from parsing partial or malformed strings which could lead to edge-case bypasses.
  if (!/^[0-9a-f]{64}$/i.test(signature)) {
    context.logger.warn({ timestamp }, 'Webhook rejected: Invalid signature format');
    throw new HTTPException(401, { message: 'Unauthorized: Invalid signature format' });
  }

  // 6. Signature Computation: Generate the expected HMAC-SHA256.
  const expectedSignature = createHmac('sha256', secret).update(rawBody).digest('hex');

  // 7. Constant-Time Comparison: Compare buffers to prevent timing attacks.
  const signatureBuffer = Buffer.from(signature, 'hex');
  const expectedSignatureBuffer = Buffer.from(expectedSignature, 'hex');

  if (signatureBuffer.length !== expectedSignatureBuffer.length || !timingSafeEqual(signatureBuffer, expectedSignatureBuffer)) {
    context.logger.warn({ timestamp }, 'Webhook rejected: Signature mismatch');
    context.logger.debug({ received: signature, expected: expectedSignature, body: maskData(JSON.parse(rawBody || '{}')) }, 'Detailed signature mismatch data');
    throw new HTTPException(401, { message: 'Unauthorized: Invalid signature' });
  }

  // 8. Safe JSON Parsing: Attach the validated payload to the context.
  try {
    const body = JSON.parse(rawBody);
    requestContext.set('webhookBody', body);
  } catch (error) {
    context.logger.error({ error }, 'Webhook rejected: Malformed JSON');
    context.logger.debug({ rawBody }, 'Malformed body content (unparseable)');
    throw new HTTPException(400, { message: 'Bad Request: Invalid JSON' });
  }

  await next();
}
