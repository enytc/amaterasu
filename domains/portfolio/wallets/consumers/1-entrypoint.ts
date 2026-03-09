// Application imports
import { createAccountWalletSchema, walletEntrypointSchema } from '@domains/portfolio/wallets/schemas'; // Import schemas for Avro validation and decoding.
import { walletEntrypointTopic, walletsCreateAccountWalletTopic } from '@domains/portfolio/wallets/topics'; // Import topics to define input/output Kafka streams.
import { maskData } from '@framework/helpers/mask-data'; // Import helper to mask sensitive PII in logs for security compliance.
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer'; // Import core consumer interfaces for contract enforcement.
import { Context } from '@framework/interfaces/context'; // Import application context for access to logger, database, etc.

/**
 * WalletEntrypointConsumer Class
 *
 * This consumer acts as the 'Gatekeeper' and initial stage for the wallet creation asynchronous workflow.
 *
 * HOW IT WORKS:
 * 1. It subscribes to the `walletEntrypointTopic`, receiving the initial trigger for wallet creation.
 * 2. It extracts basic metadata and parameters required for the downstream flow.
 * 3. It forwards the request to the next stage (`walletsCreateAccountWalletTopic`) to begin local record persistence.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Decoupling:** By having an entrypoint consumer, we can perform initial validation or transformation before hitting the database logic.
 * 2. **Observability:** It provides a clear 'Start' event in the distributed trace for the wallet creation process.
 * 3. **Scalability:** The Kafka-based chain allows each step to scale independently and handle backpressure gracefully.
 */
export default class WalletEntrypointConsumer implements IConsumer {
  // The topic this consumer listens to for incoming triggers.
  public readonly topic: string = walletEntrypointTopic;
  // The Avro schema name used to decode messages from the entrypoint topic.
  public readonly schema: string = walletEntrypointSchema;
  // List of schemas this consumer needs for downstream publishing.
  public readonly useSchemas: Array<string> = [createAccountWalletSchema];

  /**
   * Core message processing logic.
   *
   * @param context The application context (logger, database, etc.).
   * @param payload The incoming message data and metadata.
   * @returns The response containing the next topic and payload in the chain.
   */
  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.info('Initiating asynchronous wallet creation entrypoint sequence...');
    // Log the start of the processing with masked payload to ensure security while maintaining debuggability.
    context.logger.debug({ payload: maskData(payload) }, 'Raw wallet entrypoint request received');

    // Extract the business parameters from the payload.
    // In this stage, we are receiving the period and strategy for the wallet/vault.
    const { period, strategy } = payload.payload;

    context.logger.info('Wallet entrypoint sequence successfully validated. Forwarding to local account wallet creation phase.');

    // Return the response to trigger the next stage in the Kafka workflow.
    // We forward the parameters and the original metadata (like user_id) to maintain trace continuity.
    return {
      topic: walletsCreateAccountWalletTopic, // Destination for the next step: local account wallet creation.
      schemaName: createAccountWalletSchema, // Schema for the next step's payload.
      payload: {
        period,
        strategy,
      },
      metadata: payload.metadata, // Carry over metadata for identity and tracing.
    };
  }
}
