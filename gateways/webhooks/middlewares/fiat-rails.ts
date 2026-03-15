// Application imports
import { Context } from '@framework/interfaces/context'; // Universal dependency container.

// Module imports
import { createHash, createVerify } from 'crypto'; // Node.js native crypto for secure signature verification.
import { Context as RequestContext } from 'hono'; // HTTP framework context.
import { HTTPException } from 'hono/http-exception'; // Standardized HTTP error handling.

/**
 * WebhookEvent Interface
 * WHY: Enforces strict typing for the parsed webhook body, avoiding the use of 'any'.
 */
interface WebhookEvent {
  api_version: string;
  event_id: string;
  event_category: string;
  event_type: string;
  event_object: Record<string, unknown>;
  event_object_changes?: Record<string, unknown>;
  event_created_at: string;
}

/**
 * FiatRailsMiddleware
 *
 * HOW IT WORKS:
 * 1. Validates the presence of the 'x-webhook-signature' header.
 * 2. Parses the timestamp and signature parts from the header.
 * 3. Enforces a strict 10-minute freshness window for the timestamp to prevent replay attacks.
 * 4. Reconstructs the signed payload as `<timestamp>.<rawBody>`.
 * 5. Uses RSA-SHA256 to verify the signature against the configured public key.
 * 6. Parses the validated payload and stores it in the Hono context for the downstream route handler.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Zero-Trust Validation:** No processing occurs before the request's origin and integrity are verified.
 * 2. **Provider Specifications:** Implements the specific RSA-SHA256 verification flow required by the fiat rails provider.
 * 3. **Resilience & Security:** Mitigates replay attacks and strictly validates the cryptographic signature.
 */
export default async function FiatRailsMiddleware(context: Context, requestContext: RequestContext, next: () => Promise<void>): Promise<void> {
  const signatureHeader = requestContext.req.header('x-webhook-signature');

  // 1. Configuration Check.
  const publicKey = context.config.providers.bridge.webhookPublicKey;
  if (!publicKey) {
    // WHY: Immediate fatal log if secrets are missing to alert SRE/DevOps.
    context.logger.fatal('BRIDGE_WEBHOOK_PUBLIC_KEY is not configured. Webhook processing is disabled for security.');
    throw new HTTPException(500, { message: 'Internal Server Error: Security configuration missing' });
  }

  // 2. Header Validation.
  if (!signatureHeader) {
    // WHY: Rejects unauthenticated traffic early to save resources.
    context.logger.warn('Webhook rejected: Missing security headers');
    throw new HTTPException(401, { message: 'Unauthorized: Missing security headers' });
  }

  // 3. Raw Body Extraction.
  const rawBody = await requestContext.req.text();
  if (!rawBody) {
    // WHY: Empty payloads cannot be verified and contain no actionable events.
    context.logger.warn('Webhook rejected: Empty request body');
    throw new HTTPException(400, { message: 'Bad Request: Empty body' });
  }

  // 4. Parse signature header
  // HOW: Expects format like t=1614556800,v0=a1b2c3d4...
  const signatureParts = signatureHeader.split(',');
  const timestampPart = signatureParts.find((part) => part.startsWith('t='))?.split('=')[1];
  const signaturePart = signatureParts.find((part) => part.startsWith('v0='))?.split('=')[1];

  if (!timestampPart || !signaturePart) {
    // WHY: Ensures all required parts of the provider's custom header exist before proceeding.
    context.logger.warn({ signatureHeader }, 'Webhook rejected: Malformed signature header');
    throw new HTTPException(401, { message: 'Unauthorized: Malformed signature header' });
  }

  // 5. Freshness Check.
  const webhookTimestamp = parseInt(timestampPart, 10);
  const currentTime = Date.now();

  // WHY: Mitigates replay attacks by enforcing a strict 600,000ms (10 min) temporal window.
  // HOW: Compares the extracted timestamp against the system's current time.
  if (isNaN(webhookTimestamp) || currentTime - webhookTimestamp > 600000) {
    context.logger.warn({ webhookTimestamp, currentTime }, 'Webhook rejected: Timestamp expired or invalid');
    throw new HTTPException(401, { message: 'Unauthorized: Timestamp expired' });
  }

  // 6. Signature Verification.
  let verified = false;
  try {
    // HOW: Recreate the signed payload format exactly as expected by the provider.
    const signedPayload = `${timestampPart}.${rawBody}`;

    // HOW: Create a SHA256 digest of the signed payload as required by provider.
    const digest = createHash('sha256').update(signedPayload).digest();

    // HOW: Verify the RSA-SHA256 signature using the known public key.
    const verifier = createVerify('RSA-SHA256');
    verifier.update(digest);
    verified = verifier.verify(publicKey, signaturePart, 'base64');
  } catch (error: unknown) {
    // WHY: Safely handle any crypto internal errors without crashing the service.
    const errorMessage = error instanceof Error ? error.message : 'Unknown cryptographic error';
    context.logger.error({ error: errorMessage }, 'Webhook signature verification threw an error');
    throw new HTTPException(500, { message: 'Internal Server Error: Cryptographic failure' });
  }

  // 7. Final Verdict.
  if (!verified) {
    // WHY: Aborts processing immediately if the cryptographic check fails.
    context.logger.warn({ timestampPart }, 'Webhook rejected: Signature mismatch');
    context.logger.debug(
      {
        receivedSignature: signaturePart,
        bodyPreview: rawBody.substring(0, 100), // HOW: Log only a preview to avoid leaking full PII.
      },
      'Detailed signature mismatch data',
    );
    throw new HTTPException(401, { message: 'Unauthorized: Invalid signature' });
  }

  // 8. Parse JSON for processing.
  let jsonBody: WebhookEvent;
  try {
    jsonBody = JSON.parse(rawBody) as WebhookEvent;
  } catch (error) {
    // WHY: Ensures the payload is valid JSON. We parse after cryptographic validation to save CPU on invalid payloads.
    context.logger.error({ error }, 'Webhook rejected: Malformed JSON');
    throw new HTTPException(400, { message: 'Bad Request: Invalid JSON' });
  }

  context.logger.info({ event_id: jsonBody.event_id, event_type: jsonBody.event_type }, 'Webhook verified successfully');

  // 9. Store for route handler.
  // HOW: Uses Hono's context 'set' to pass the strongly typed body downstream.
  requestContext.set('webhookBody', jsonBody);

  await next();
}
