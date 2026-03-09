// Application imports
import config from '@config/configuration'; // Universal system configurations.
import { pushSenderSchema } from '@domains/communications/push/schemas'; // WHY: Enforces Avro schema compatibility.
import { pushSenderTopic } from '@domains/communications/push/topics'; // WHY: Target topic for all system push alerts.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Prevents device tokens and PII leaks in logs.
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer'; // Consumer contracts for Kafka.
import { Context } from '@framework/interfaces/context'; // Universal dependency container.
import { TransientConsumerError } from '@framework/kafka/consumer'; // Error class for triggering exponential backoff.

// Module imports
import { Expo, ExpoPushMessage } from 'expo-server-sdk';

/**
 * Expo Client Singleton
 *
 * HOW IT WORKS:
 * Initializes the Expo SDK client once per Node.js process to preserve memory and connection pools.
 * Uses the secure accessToken to bypass default API rate limits.
 */
const expo = new Expo({
  accessToken: config.providers.expo.accessToken || undefined,
});

/**
 * PushConsumer
 *
 * HOW IT WORKS:
 * Consumes push notification events from Kafka to be delivered to mobile devices via Expo.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Async Delivery:** Decouples business logic from mobile provider (FCM/APNs) latency and downtime.
 * **Retry Logic:** Kafka handles backpressure and retries for unreliable network conditions using TransientConsumerError.
 */
export default class PushConsumer implements IConsumer {
  public readonly topic: string = pushSenderTopic;
  public readonly schema: string = pushSenderSchema;
  public readonly useSchemas: Array<string> = [];

  /**
   * processMessage
   *
   * HOW IT WORKS:
   * 1. Extracts the user identity, subject, and message body.
   * 2. Dynamically queries the database for the user's most recently active device.
   * 3. Validates the structural integrity of the push token against Expo formats.
   * 4. Sends the push notification payload asynchronously to Expo servers.
   * 5. Interprets Expo ticket errors to identify transient network drops vs permanent token revocation.
   */
  public async processMessage(context: Context, payload: ConsumerPayload) {
    const userId = payload.metadata['user_id'] as string;
    context.logger.info({ userId, topic: this.topic }, 'Initiating push notification delivery processing sequence...');

    context.logger.debug({ payload: maskData(payload) }, 'Raw push notification payload received');

    // Extract payload properties defined in our Avro schema (sender.avdl).
    const { subject, message: body, badge } = payload.payload;

    context.logger.debug({ userId }, 'Querying database for active user devices...');

    const prisma = context.database!.getClient();

    // HOW: Retrieve the most recently used device for the user to ensure we target their active hardware.
    const device = await prisma.devices.findFirst({
      where: { userId },
      orderBy: { lastUsedAt: 'desc' },
    });

    if (!device || !device.pushToken) {
      context.logger.info({ userId }, 'User has no registered devices or push tokens. Safely skipping delivery.');
      return {}; // WHY: It's perfectly valid for a user not to have the app installed. Do not DLQ.
    }

    const pushToken = device.pushToken;

    // Check that the push token has a valid Expo format. If it doesn't, do not retry.
    if (!Expo.isExpoPushToken(pushToken)) {
      context.logger.error({ userId, pushToken: maskData(pushToken) }, 'Push token format is structurally invalid in database. Aborting delivery.');

      // OPTIONAL: We could technically delete the invalid token here, but throwing sends it to DLQ for manual review.
      throw new Error(`Push token is not a valid Expo push token`);
    }

    context.logger.debug({ userId }, 'Constructing secure Expo push message payload...');

    // Construct the single message targeting the device.
    const messages: ExpoPushMessage[] = [
      {
        to: pushToken,
        sound: 'default',
        title: subject,
        body,
        data: { userId }, // Included for app-side routing or telemetry if needed.
        badge: badge !== undefined && badge !== null ? badge : undefined, // Native iOS/Android icon badging
      },
    ];

    // The Expo push notification service accepts batches. Even for a single message,
    // chunking strictly ensures payload size limits are respected.
    const chunks = expo.chunkPushNotifications(messages);

    context.logger.info({ userId }, 'Transmitting push notification payload to Expo network boundary...');

    for (const chunk of chunks) {
      try {
        const ticketChunk = await expo.sendPushNotificationsAsync(chunk);

        context.logger.debug({ ticketChunk }, 'Raw Expo network ticket response');

        for (const ticket of ticketChunk) {
          // If a ticket contains an error code, it means Expo accepted the HTTP request but rejected the token.
          if (ticket.status === 'error') {
            const { message, details } = ticket;
            const errorLiteral = details?.error;

            // 'DeviceNotRegistered' is a permanent error meaning the user uninstalled the app or revoked permissions.
            // We should NOT throw a transient error here because retrying will never work.
            if (errorLiteral === 'DeviceNotRegistered') {
              context.logger.warn({ userId, errorLiteral, message }, 'Expo permanently rejected delivery. Device token revoked by Apple/Google.');
              throw new Error(`Expo permanently rejected delivery: ${errorLiteral} - ${message}`);
            } else {
              // For rate-limits ('MessageRateExceeded') or other transient API faults inside Expo, trigger Kafka backoff.
              context.logger.warn({ userId, errorLiteral, message }, 'Expo transiently rejected delivery. Triggering exponential backoff.');
              throw new TransientConsumerError(`Expo transient delivery fault: ${errorLiteral} - ${message}`);
            }
          }
        }
      } catch (error) {
        // If the `sendPushNotificationsAsync` violently fails (e.g. DNS failure, network partition to Expo API).
        if (error instanceof TransientConsumerError) throw error; // Re-throw internally generated transients

        const errorMessage = error instanceof Error ? error.message : String(error);
        context.logger.error({ err: error, userId }, 'Catastrophic network drop while communicating with Expo API. Triggering backoff.');
        throw new TransientConsumerError(`Catastrophic Expo network drop: ${errorMessage}`);
      }
    }

    context.logger.info({ userId, topic: this.topic }, 'Push notification delivery process completed successfully.');

    return {};
  }
}
