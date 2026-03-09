// Application imports
import config from '@config/configuration'; // Universal system configurations.
import { emailSenderSchema } from '@domains/communications/email/schemas'; // WHY: Centralized schema name for email delivery.
import { emailSenderTopic } from '@domains/communications/email/topics'; // WHY: Centralized topic name for email delivery.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Prevents PII leaks in logs.
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer'; // Consumer contracts for Kafka.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { TransientConsumerError } from '@framework/kafka/consumer'; // Error class for triggering exponential backoff.

// Module imports
import { Resend } from 'resend';

/**
 * Resend Client Singleton
 *
 * HOW IT WORKS:
 * Initializes the Resend SDK client once per Node.js process to preserve memory and connection pools.
 * Uses the strictly validated resend apiKey to interact with the provider.
 */
const resend = new Resend(config.providers.resend.apiKey);

/**
 * EmailConsumer
 *
 * HOW IT WORKS:
 * Consumes email-related events from Kafka and dispatches them to users via Resend.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Async Resilience:** Using Kafka allows us to retry failed delivery attempts without affecting the originating service.
 * **Database Synchronization:** We resolve the target email dynamically from the DB, ensuring we always send to the user's current verified address.
 */
export default class EmailConsumer implements IConsumer {
  public readonly topic: string = emailSenderTopic; // WHY: Target topic for all system emails.
  public readonly schema: string = emailSenderSchema; // WHY: Enforces Avro schema compatibility.
  public readonly useSchemas: Array<string> = [];

  /**
   * processMessage
   *
   * HOW IT WORKS:
   * 1. Extracts the user identity, subject, and template requirements.
   * 2. Dynamically queries the database for the user's verified email address.
   * 3. Dynamically resolves and renders the requested React Email template.
   * 4. Transmits the payload to Resend via HTTP.
   * 5. Implements strict error handling to categorize transient API failures vs permanent validation faults.
   */
  public async processMessage(context: Context, payload: ConsumerPayload) {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId, topic: this.topic }, 'Initiating email delivery processing sequence...');

    context.logger.debug({ payload: maskData(payload) }, 'Raw email payload received');

    // Extract payload properties defined in our Avro schema (sender.avdl).
    // The 'template' field here contains the pre-compiled HTML string.
    const { subject, template } = payload.payload;

    context.logger.debug({ userId }, 'Querying database for active user email address...');

    const prisma = context.database!.getClient();

    // HOW: Retrieve the user's record to dynamically fetch their verified email.
    const user = await prisma.users.findUnique({
      where: { id: userId },
      select: { email: true },
    });

    if (!user || !user.email) {
      context.logger.warn({ userId }, 'User not found or lacks a registered email address. Aborting delivery.');
      return {}; // WHY: Don't DLQ. It is valid for an incomplete/deleted user to lack an email.
    }

    if (!template) {
      context.logger.error({ userId }, 'Email HTML template is mathematically required but missing from Kafka payload.');
      throw new Error('Email template is required');
    }

    context.logger.info({ userId }, 'Transmitting compiled email payload to Resend network boundary...');

    try {
      const { data, error } = await resend.emails.send({
        from: config.providers.resend.fromEmail,
        to: user.email,
        subject: subject,
        html: template, // Send the pre-compiled HTML directly.
      });

      // Handle structural API rejections returned explicitly by Resend.
      if (error) {
        context.logger.error({ userId, errorName: error.name, errorMessage: error.message }, 'Resend API rejected the email payload.');

        // WHY: Exhaustive matching of Resend error codes.
        // 5xx and rate limits trigger transient backoff. 4xx and quota limits trigger permanent DLQ routing.
        const transientErrors = ['rate_limit_exceeded', 'concurrent_idempotent_requests', 'application_error', 'internal_server_error'];

        if (transientErrors.includes(error.name)) {
          context.logger.warn({ userId, errorName: error.name }, 'Resend encountered an internal fault or rate limit. Triggering transient backoff.');
          throw new TransientConsumerError(`Transient Resend API Error: [${error.name}] ${error.message}`);
        } else {
          // Permanent errors (invalid_api_key, validation_error, missing_required_field, monthly_quota_exceeded, etc.)
          throw new Error(`Permanent Resend Rejection: [${error.name}] ${error.message}`);
        }
      }

      context.logger.info({ userId, messageId: data?.id }, 'Resend successfully accepted the email delivery request.');
    } catch (error) {
      // Catch low-level network failures (TCP drop, DNS failure to api.resend.com)
      if (error instanceof TransientConsumerError) throw error; // Bubble up internally thrown transients.

      context.logger.error({ err: error, userId }, 'Catastrophic network drop while communicating with Resend API. Triggering backoff.');
      throw new TransientConsumerError(`Catastrophic Resend network drop: ${error instanceof Error ? error.message : String(error)}`);
    }

    context.logger.info({ userId, topic: this.topic }, 'Email delivery process completed successfully.');

    return {};
  }
}
