// Application imports
import { kycWebhookSchema } from '@domains/cashflows/kyc/schemas';
import { kycWebhookTopic } from '@domains/cashflows/kyc/topics';
import { deriveIdempotencyKey } from '@framework/helpers/derive-idempotency-key';
import { Context } from '@framework/interfaces/context';
import { IRoute } from '@framework/interfaces/route';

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
  public readonly method: string = 'POST';

  /**
   * Endpoint path.
   */
  public readonly path: string = '/kyc';

  /**
   * Middleware stack for this route.
   */
  public readonly useMiddlewares: Array<string> = ['gateways/webhooks/middlewares/kyc'];

  /**
   * Avro schemas used by this route.
   */
  public readonly useSchemas: Array<string> = [kycWebhookSchema];

  /**
   * Handles the incoming KYC webhook.
   *
   * @param context Application context.
   * @param requestContext Hono request context.
   * @returns A 200 OK response.
   */
  public async handler(context: Context, requestContext: RequestContext): Promise<Response> {
    // 1. Retrieve the validated body from the request context.
    const body = requestContext.get('webhookBody');

    context.logger.info({ session_id: body.session_id, status: body.status }, 'Received verified KYC webhook');

    // 2. Publish the event to Kafka.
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
        idempotency_key: deriveIdempotencyKey({ sessionId: body.session_id, status: body.status }),
      },
    });

    // 3. Return 200 OK immediately.
    return requestContext.json({ success: true }, 200);
  }
}
