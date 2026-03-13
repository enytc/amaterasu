// Application imports
import { kycWebhookSchema } from '@domains/cashflows/kyc/schemas'; // WHY: Maintains schema consistency for Kafka deserialization.
import { kycWebhookTopic } from '@domains/cashflows/kyc/topics'; // WHY: Source topic for verified identity events.
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer'; // Consumer contracts.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { KYCStatus } from '@prisma/client'; // WHY: Database types for strict state transitions.

/**
 * KYCWebhookProcessorConsumer
 *
 * Final stage of the asynchronous KYC pipeline. Responsible for reconciling external provider events with internal user state.
 *
 * HOW IT WORKS:
 * 1. Consumes 'verified' identity events from Kafka.
 * 2. Maps the provider-specific status string to the internal 'KYCStatus' enum.
 * 3. Executes an atomic transaction to update the user's KYC record and overall approval flag.
 * 4. Publishes a real-time event to the frontend via PubSub after a safety delay.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Atomicity:** It is critical that 'Users.isApproved' remains in sync with the 'KYCs' record to prevent fraudulent fund movements.
 * **Eventual Consistency:** The 5s delay before PubSub publishing ensures that database replicas have synchronized, preventing "ghost" data in the UI.
 * **Fault Tolerance:** If a webhook is processed but the user update fails, Kafka will retry, ensuring identity state is never lost.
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
   * processMessage
   *
   * HOW IT WORKS:
   * 1. Extracts the 'userId' from 'vendor_data' (standard field for Didit events).
   * 2. Maps the string status to our internal state machine.
   * 3. Performs cross-table updates (KYCs and Users) in a single transaction.
   * 4. Triggers real-time UI updates.
   */
  public async processMessage(context: Context, payload: ConsumerPayload) {
    // 1. Payload decomposition.
    const { status, vendor_data: userId, session_id: sessionId } = payload.payload;

    context.logger.info({ userId, status, sessionId }, 'Initiating KYC webhook event reconciliation...');

    if (!userId) {
      // WHY: Fatal error as we cannot map the identity event to a system user.
      context.logger.error({ sessionId }, 'User ID (vendor_data) missing in KYC webhook, ignoring message');
      return {};
    }

    const prisma = context.database!.getClient();

    // 2. Status Mapping.
    // WHY: Decouples internal logic from external provider terminology.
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
    const isApproved = kycStatus === KYCStatus.APPROVED;

    const approvedAt = isApproved ? new Date() : undefined;

    context.logger.debug({ userId, mappedStatus: kycStatus, isApproved }, 'Executing atomic database reconciliation for KYC state...');

    // 3. Atomic State Reconciliation.
    // WHY: Use $transaction to avoid race conditions where a user could be verified but not 'approved' for transactions.
    await prisma.$transaction([
      // HOW: Upsert ensures that even if our local record creation failed initially, the webhook will fix it.
      prisma.kYCs.upsert({
        where: { userId },
        create: {
          userId,
          sessionId,
          kycStatus,
          approvedAt,
        },
        update: {
          sessionId,
          kycStatus,
          approvedAt,
        },
      }),
      // HOW: Promotes the user to 'approved' status, unlocking financial gateway access.
      prisma.users.update({
        where: { id: userId },
        data: { isApproved },
      }),
    ]);

    context.logger.debug({ userId }, 'Database reconciliation successful. Waiting for replication consensus before emitting UI event...');

    // 4. UI Synchronization.
    // WHY: 5-second sleep compensates for database read-replica lag and allows background jobs to finish.
    await new Promise((resolve) => setTimeout(resolve, 5000));

    // HOW: Emits a system event that the GraphQL Gateway picks up to push UI updates.
    await context.pubSub?.publish('ONBOARDING_STATUS_CHANGED', {
      onboardingStatusChanged: { userId, approved: isApproved },
    });

    context.logger.info({ userId, kycStatus, isApproved }, 'User KYC status reconciliation complete and real-time event successfully published');

    return {};
  }
}
