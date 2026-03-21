// Application imports
import { kycWebhookSchema } from '@domains/cashflows/kyc/schemas'; // Avro schema for Kafka serialization.
import { kycWebhookTopic } from '@domains/cashflows/kyc/topics'; // Kafka topic for KYC events.
import { deriveIdempotencyKey } from '@framework/helpers/derive-idempotency-key'; // WHY: Ensures idempotent processing in consumers.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { IRoute } from '@framework/interfaces/route'; // Webhook route contract.

// Module imports
import { Context as RequestContext } from 'hono';

/**
 * KYCRoute Class
 *
 * HOW IT WORKS:
 * 1. Receives the verified and parsed KYC webhook body from the middleware.
 * 2. Publishes the event to a Kafka topic for asynchronous processing.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Decoupling:** Offloads heavy business logic (DB updates, notifications) to a background consumer.
 * 2. **Scalability:** Kafka ensures events are reliably processed even during traffic spikes.
 * 3. **Availability:** Returns 200 OK immediately to the provider as per their retry policy.
 */
export default class KYCRoute implements IRoute {
  /**
   * HTTP method for the route.
   */
  public readonly method: string = 'POST'; // HOW: Webhooks are always POST as per provider.

  /**
   * Endpoint path.
   */
  public readonly path: string = '/kyc'; // WHY: Predictable endpoint specifically for identity events.

  /**
   * Middleware stack for this route.
   */
  public readonly useMiddlewares: Array<string> = ['gateways/webhooks/middlewares/kyc']; // WHY: Enforces strict cryptographic validation before reaching the handler.

  /**
   * Avro schemas used by this route.
   */
  public readonly useSchemas: Array<string> = [kycWebhookSchema];

  /**
   * handler
   *
   * HOW IT WORKS:
   * 1. Extracts the pre-validated body from the request.
   * 2. Publishes a structured event to Kafka for background processing.
   * 3. Responds with success immediately.
   */
  public async handler(context: Context, requestContext: RequestContext): Promise<Response> {
    // 1. Retrieve the validated body.
    const body = requestContext.get('webhookBody');

    // WHY: Fast logging for initial event receipt visibility.
    context.logger.info({ session_id: body.session_id, status: body.status }, 'Received verified KYC webhook');

    // 2. Publish to Kafka.
    // WHY: Decouples the webhook ingestion from heavy state updates, ensuring high availability.
    await context.dataStreaming?.publish({
      topic: kycWebhookTopic,
      schemaName: kycWebhookSchema,
      payload: {
        session_id: body.session_id,
        status: body.status,
        webhook_type: body.webhook_type,
        created_at: body.created_at,
        timestamp: body.timestamp,
        workflow_id: body.workflow_id,
        vendor_data: body.vendor_data || null,
        metadata: body.metadata ? JSON.stringify(body.metadata) : null,
        decision: body.decision ? JSON.stringify(body.decision) : null,
      },
      metadata: {
        user_id: body.vendor_data,
        // HOW: Derives a unique key to prevent duplicate processing in downstream consumers.
        idempotency_key: deriveIdempotencyKey({ sessionId: body.session_id, status: body.status }),
      },
    });

    // 3. Responds immediately.
    // WHY: External providers often have short timeouts and will retry if we don't respond quickly.
    return requestContext.json({ received: true }, 200);
  }
}
