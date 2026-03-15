// Application imports
import { findCustomerId } from '@domains/cashflows/operator/helpers/fiat-rails-finder'; // WHY: Extracts the customer ID from polymorphic webhook payloads.
import { operatorWebhookSchema } from '@domains/cashflows/operator/schemas'; // Avro schema for Kafka serialization. WHY: Enforces payload structure contract.
import { operatorWebhookTopic } from '@domains/cashflows/operator/topics'; // Kafka topic for Operator events. WHY: Designated channel for fiat operations.
import { deriveIdempotencyKey } from '@framework/helpers/derive-idempotency-key'; // WHY: Ensures idempotent processing in downstream consumers.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { IRoute } from '@framework/interfaces/route'; // Webhook route contract.

// Module imports
import { Context as RequestContext } from 'hono';

/**
 * WebhookEvent Interface
 * WHY: Enforces strict typing for the parsed webhook body, avoiding the use of 'any'.
 */
export interface WebhookEvent {
  api_version: string;
  event_id: string;
  event_category: string;
  event_type: string;
  event_object: Record<string, unknown>;
  event_object_changes?: Record<string, unknown>;
  event_created_at: string;
}

/**
 * FiatRailsRoute Class
 *
 * HOW IT WORKS:
 * 1. Receives the verified and parsed fiat rails webhook body from the middleware.
 * 2. Publishes the event to a Kafka topic for asynchronous processing.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Decoupling:** Offloads heavy business logic (DB updates, notifications) to a background consumer.
 * 2. **Scalability:** Kafka ensures events are reliably processed even during traffic spikes.
 * 3. **Availability:** Returns 200 OK immediately to the provider as per their retry policy.
 */
export default class FiatRailsRoute implements IRoute {
  /**
   * HTTP method for the route.
   */
  public readonly method: string = 'POST'; // HOW: Webhooks are always POST as per provider specs.

  /**
   * Endpoint path.
   */
  public readonly path: string = '/fiat-rails'; // WHY: Predictable endpoint specifically for fiat rails events.

  /**
   * Middleware stack for this route.
   */
  public readonly useMiddlewares: Array<string> = ['gateways/webhooks/middlewares/fiat-rails']; // WHY: Enforces strict cryptographic validation before reaching the handler.

  /**
   * Avro schemas used by this route.
   */
  public readonly useSchemas: Array<string> = [operatorWebhookSchema];

  /**
   * handler
   *
   * HOW IT WORKS:
   * 1. Extracts the pre-validated body from the request context.
   * 2. Extracts the customer ID from the event object.
   * 3. Finds the associated user ID from the database.
   * 4. Publishes a structured event to Kafka with user metadata for background processing.
   * 5. Responds with success immediately.
   */
  public async handler(context: Context, requestContext: RequestContext): Promise<Response> {
    // 1. Retrieve the validated body.
    // HOW: The body is injected by the fiat-rails middleware.
    const body = requestContext.get('webhookBody') as WebhookEvent;

    // WHY: Comprehensive logging for audit trail and observability.
    context.logger.info(
      {
        event_id: body.event_id,
        event_type: body.event_type,
        event_category: body.event_category,
        api_version: body.api_version,
      },
      'Received verified fiat rails webhook',
    );

    // 2. Extract Customer ID and Find User.
    // HOW: Uses the specialized helper to find the customer ID in the polymorphic event object.
    const customerId = findCustomerId(body.event_category, body.event_object);

    // WHY: Initialize user_id as null, only populating if a record exists.
    let userId: string | null = null;

    // HOW: Perform a lookup in the 'users' table using the provider-specific customer ID.
    if (customerId) {
      // WHY: Retrieves only the 'id' field for efficiency.
      const user = await context.database?.getClient().users.findUnique({
        where: { fiatRailsUserId: customerId },
        select: { id: true },
      });

      // HOW: Assign the internal user ID if found.
      if (user) {
        userId = user.id;
      }
    }

    // 3. Validation Guard.
    // WHY: The downstream Kafka consumer strictly requires a valid internal user_id to process the event.
    // If we cannot identify the user, we log an error with full context and return 400 Bad Request. 
    // This tells the provider the request cannot be fulfilled as-is, triggering their retry logic 
    // to handle potential race conditions (e.g., webhook arrives before user creation is fully committed).
    if (!userId) {
      context.logger.error(
        {
          event_id: body.event_id,
          customer_id: customerId,
          event_type: body.event_type,
          event_category: body.event_category,
        },
        'Fiat rails webhook received for unknown user; triggering retry',
      );
      return requestContext.json({ error: 'Incomplete request: User not found', customer_id: customerId }, 400);
    }

    // 4. Publish to Kafka.
    // WHY: Decouples the webhook ingestion from heavy state updates, ensuring high availability.
    await context.dataStreaming?.publish({
      topic: operatorWebhookTopic,
      schemaName: operatorWebhookSchema,
      payload: {
        api_version: body.api_version,
        event_id: body.event_id,
        event_category: body.event_category,
        event_type: body.event_type,
        event_object: JSON.stringify(body.event_object),
        event_object_changes: body.event_object_changes ? JSON.stringify(body.event_object_changes) : null,
        event_created_at: body.event_created_at,
      },
      metadata: {
        // HOW: Derives a unique key to prevent duplicate processing in downstream consumers based on the unique values from body.
        idempotency_key: deriveIdempotencyKey({ eventId: body.event_id, eventType: body.event_type, eventCategory: body.event_category, apiVersion: body.api_version }),
        // WHY: Attach the internal user_id to the metadata. This is a mandatory field for the consumer.
        user_id: userId,
      },
    });

    // WHY: Log successful ingestion for monitoring.
    context.logger.info(
      { event_id: body.event_id, user_id: userId, event_type: body.event_type },
      'Fiat rails webhook event successfully published to Kafka',
    );

    // 5. Responds immediately.
    // WHY: External providers often have short timeouts and will retry if we don't respond quickly.
    return requestContext.json({ received: true }, 200);
  }
}
