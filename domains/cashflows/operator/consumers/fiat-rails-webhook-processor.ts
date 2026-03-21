// Application imports
import { findCustomerId } from '@domains/cashflows/operator/helpers/fiat-rails-finder'; // WHY: Centralizes polymorphic customer ID extraction.
import { operatorWebhookSchema } from '@domains/cashflows/operator/schemas'; // WHY: Maintains schema consistency for Kafka deserialization.
import { operatorWebhookTopic } from '@domains/cashflows/operator/topics'; // WHY: Source topic for verified fiat rails events.
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer'; // Consumer contracts.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.

/**
 * FiatRailsWebhookProcessorConsumer
 *
 * Consumer responsible for processing asynchronous events from the fiat rails provider.
 *
 * HOW IT WORKS:
 * 1. Consumes 'verified' operator events from Kafka.
 * 2. Uses a switch statement to route processing based on 'event_type'.
 * 3. Extracts relevant status updates (like KYC and endorsements) from the event payload.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Decoupling:** Offloads event parsing and business logic from the fast-path webhook receiver.
 * **Scalability:** Kafka ensures events are reliably processed even during traffic spikes.
 */
export default class FiatRailsWebhookProcessorConsumer implements IConsumer {
  /**
   * The topic to subscribe to.
   */
  public readonly topic: string = operatorWebhookTopic;

  /**
   * The primary schema for the message payload.
   */
  public readonly schema: string = operatorWebhookSchema;

  /**
   * Additional schemas required for processing.
   */
  public readonly useSchemas: Array<string> = [operatorWebhookSchema];

  /**
   * processMessage
   *
   * HOW IT WORKS:
   * 1. Extracts the event_type and changes from the payload.
   * 2. Routes to specific handlers based on the event type.
   */
  public async processMessage(context: Context, payload: ConsumerPayload) {
    const { event_type, event_category, event_object, event_object_changes } = payload.payload;

    context.logger.info({ event_type }, 'Initiating fiat rails webhook event processing...');

    let parsedEventObject: Record<string, unknown> | null = null;

    if (event_object) {
      try {
        parsedEventObject = JSON.parse(event_object);
      } catch (error) {
        context.logger.error({ error, event_object }, 'Failed to parse event_object');
      }
    }

    // HOW: Attempt to extract the polymorphic customer ID early so it's available for all event types.
    const customerId = parsedEventObject ? findCustomerId(event_category, parsedEventObject) : null;

    if (!customerId) {
      // WHY: If we can't identify the customer, we can't safely reconcile the state.
      context.logger.warn({ event_category }, 'Could not extract customer ID from fiat rails event payload');

      throw new Error('Could not extract customer ID from fiat rails event payload');
    }

    // 1. Route based on event type.
    switch (event_type) {
      case 'customer.updated.status_transitioned': {
        // HOW: We only process if there are changes to inspect.
        if (event_object_changes) {
          try {
            // HOW: The changes payload is serialized JSON from the webhook route.
            const changes = JSON.parse(event_object_changes);

            // 2. Extract KYC Status.
            // HOW: Get the last item of the kyc_status array if it exists.
            const kycStatusArray = changes.kyc_status;
            const latestKycStatus = Array.isArray(kycStatusArray) && kycStatusArray.length > 0 ? kycStatusArray[kycStatusArray.length - 1] : null;

            // 3. Extract PIX Endorsement Status.
            // HOW: Search the endorsements array directly for an object named 'pix' and get its status.
            let pixStatus: string | null = null;
            const endorsementsArray = changes.endorsements;

            if (Array.isArray(endorsementsArray)) {
              // HOW: Safely iterate and find the object where name is 'pix'.
              const pixEndorsement = endorsementsArray.find((endorsement) => endorsement && typeof endorsement === 'object' && endorsement.name === 'pix');

              if (pixEndorsement && typeof pixEndorsement.status === 'string') {
                pixStatus = pixEndorsement.status;
              }
            }

            // 4. Log the extracted information.
            context.logger.info(
              {
                customerId,
                extractedKycStatus: latestKycStatus,
                extractedPixStatus: pixStatus,
              },
              'Successfully extracted status updates from customer.updated.status_transitioned event',
            );
          } catch (error) {
            context.logger.error({ error, event_object_changes }, 'Failed to parse or extract from event_object_changes');
          }
        } else {
          context.logger.warn('Received customer.updated.status_transitioned but event_object_changes was null');
        }
        break;
      }
      default:
        // WHY: Safely ignore unhandled events to prevent consumer crashing.
        context.logger.debug({ event_type }, 'Unhandled fiat rails event type');
        break;
    }

    return {};
  }
}
