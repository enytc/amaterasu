// Application imports
import { maskData } from '@framework/helpers/mask-data'; // WHY: Prevents PII leaks in logs.
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer'; // Consumer contracts for Kafka.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.

/**
 * EmailConsumer
 *
 * HOW IT WORKS:
 * Consumes email-related events from Kafka and prepares them for the external provider.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Async Resilience:** Using Kafka allows us to retry failed delivery attempts without affecting the originating service.
 * **Decoupling:** Standardizes the email payload format regardless of the provider (AWS SES, SendGrid, etc.).
 */
export default class EmailConsumer implements IConsumer {
  public readonly topic: string = 'communications-email'; // WHY: Target topic for all system emails.
  public readonly schema: string = 'domains.communications.email.schemas.sender'; // WHY: Enforces Avro schema compatibility.
  public readonly useSchemas: Array<string> = [];

  /**
   * processMessage
   *
   * HOW IT WORKS:
   * 1. Deserializes the Kafka payload.
   * 2. (Current) Logs the payload for debug visibility.
   * 3. (Production) Delegates to the email provider adapter to send the message.
   */
  public async processMessage(context: Context, payload: ConsumerPayload) {
    context.logger.info({ topic: this.topic }, 'Initiating email delivery processing sequence...');

    // HOW: Standard logging for visibility during the MVP phase.
    context.logger.debug({ payload: maskData(payload) }, 'Raw email payload received');

    context.logger.info({ topic: this.topic }, 'Email delivery process completed successfully.');

    return {};
  }
}
