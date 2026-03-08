// Application imports
import { kycWebhookSchema } from '@domains/cashflows/kyc/schemas';
import { kycWebhookTopic } from '@domains/cashflows/kyc/topics';
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { KYCStatus } from '@prisma/client';

/**
 * KYCWebhookProcessorConsumer Class
 *
 * HOW IT WORKS:
 * 1. Consumes KYC webhook events from the 'cashflows.kyc.webhook' Kafka topic.
 * 2. Extracts the user ID from 'vendor_data' and the status from the payload.
 * 3. Maps the incoming status to the internal KYCStatus enum.
 * 4. Updates the 'KYCs' model with the new status and session ID.
 * 5. Updates the 'isApproved' property in the 'Users' model if the status is APPROVED.
 * 6. Publishes an 'ONBOARDING_STATUS_CHANGED' event for real-time updates.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Idempotency:** The consumer can safely re-process the same message without side effects.
 * 2. **Resilience:** If the database or pubsub is down, Kafka will retry the message later.
 * 3. **Real-time Feedback:** Immediately notifies the user via GraphQL subscriptions when their status changes.
 */
export default class KYCWebhookProcessorConsumer implements IConsumer {
  /**
   * The topic to subscribe to.
   */
  public readonly topic: string = kycWebhookTopic;

  /**
   * The primary schema for the message payload.
   */
  public readonly schema: string = kycWebhookSchema;

  /**
   * Additional schemas required for processing.
   */
  public readonly useSchemas: Array<string> = [kycWebhookSchema];

  /**
   * Processes the KYC webhook message.
   *
   * @param context Application context.
   * @param payload Message payload and metadata.
   */
  public async processMessage(context: Context, payload: ConsumerPayload) {
    const { status, vendor_data: userId, session_id: sessionId } = payload.payload;

    context.logger.info({ userId, status, sessionId }, 'Processing KYC webhook event');

    // 1. Ensure the user ID is present in the vendor_data field.
    if (!userId) {
      context.logger.error({ sessionId }, 'User ID (vendor_data) missing in KYC webhook, ignoring message');
      return {};
    }

    // 2. Initialize the Prisma client from the database dependency in the context.
    const prisma = context.database!.getClient();

    // 3. Map the incoming status string to the internal KYCStatus enum.
    const kycStatusMap: Record<string, KYCStatus> = {
      'Not Started': KYCStatus.NOT_STARTED,
      'In Progress': KYCStatus.IN_PROGRESS,
      Approved: KYCStatus.APPROVED,
      Declined: KYCStatus.DECLINED,
      'In Review': KYCStatus.IN_REVIEW,
      Resubmitted: KYCStatus.RESUBMITTED,
      Expired: KYCStatus.EXPIRED,
      Abandoned: KYCStatus.ABANDONED,
      'Kyc Expired': KYCStatus.KYC_EXPIRED,
    };

    const kycStatus = kycStatusMap[status] || KYCStatus.NOT_STARTED;

    // 4. Determine if the user should be marked as approved.
    const isApproved = kycStatus === KYCStatus.APPROVED;

    // 5. Update the KYC record and User record in a transaction to ensure atomicity.
    await prisma.$transaction([
      // Update or create the KYC record.
      prisma.kYCs.upsert({
        where: { userId },
        create: {
          userId,
          sessionId,
          kycStatus,
        },
        update: {
          sessionId,
          kycStatus,
        },
      }),
      // Update the user's approval status.
      prisma.users.update({
        where: { id: userId },
        data: { isApproved },
      }),
    ]);

    // 5. Notify the system and frontend via PubSub.
    // WHY: We add a 5-second delay to ensure all database transactions are fully committed
    // and replicated across all instances before the frontend receives the update signal.
    await new Promise((resolve) => setTimeout(resolve, 5000));

    await context.pubSub?.publish('ONBOARDING_STATUS_CHANGED', {
      onboardingStatusChanged: { userId, approved: isApproved },
    });

    context.logger.info({ userId, kycStatus, isApproved }, 'User KYC status and approval updated and event published');

    return {};
  }
}
