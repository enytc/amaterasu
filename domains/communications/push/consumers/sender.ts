// Application imports
import { maskData } from '@framework/helpers/mask-data'; // WHY: Prevents device tokens and PII leaks in logs.
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer'; // Consumer contracts for Kafka.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.

/**
 * PushConsumer
 *
 * HOW IT WORKS:
 * Consumes push notification events from Kafka to be delivered to mobile devices.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Async Delivery:** Decouples business logic from mobile provider (FCM/APNs) latency and downtime.
 * **Retry Logic:** Kafka handles backpressure and retries for unreliable network conditions.
 */
export default class PushConsumer implements IConsumer {
  public readonly topic: string = 'communications-push'; // WHY: Target topic for all system push alerts.
  public readonly schema: string = 'domains.communications.push.schemas.sender'; // WHY: Enforces Avro schema compatibility.
  public readonly useSchemas: Array<string> = [];

  /**
   * processMessage
   *
   * HOW IT WORKS:
   * 1. Receives the push payload (title, body, token).
   * 2. (Current) Logs the payload for traceability.
   * 3. (Production) Calls the push provider service to dispatch to devices.
   */
  public async processMessage(context: Context, payload: ConsumerPayload) {
    context.logger.info({ topic: this.topic }, 'Initiating push notification delivery processing sequence...');

    // HOW: Standard logging for visibility during the MVP phase.
    context.logger.debug({ payload: maskData(payload) }, 'Raw push notification payload received');

    context.logger.info({ topic: this.topic }, 'Push notification delivery process completed successfully.');

    return {};
  }
}
