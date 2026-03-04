// Application imports
import { walletEntrypointSchema } from '@domains/portfolio/wallets/schemas'; // Avro schema names for wallet operations.
import { walletEntrypointTopic } from '@domains/portfolio/wallets/topics'; // Kafka topics for wallet creation.
import { CreateVaultValidation } from '@domains/portfolio/vaults/validations/create-vault'; // Validation schema for vault creation.
import { validateInput, ValidatorMode } from '@framework/dependencies/validator'; // Helper to execute zod validations.
import { generateUUID } from '@framework/helpers/uuid'; // Helper to generate unique identifiers.
import type { Context } from '@framework/interfaces/context'; // Application dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base implementation classes.

// Module imports
import { PrismaClient, StrategyType, Vaults } from '@prisma/client'; // Strategy profiles (e.g., STABILITY, WEALTH).
import { DateTime } from 'luxon'; // Date and time utility for reliable calculations.

/**
 * VaultParams Type
 * Represents the investment parameters passed along the wallet creation chain.
 */
export type VaultParams = {
  period: number;
  strategy: string;
  startedAt: string;
  unlockAt: string;
};

/**
 * VaultCreationRequest Type
 *
 * Defines the parameters required to initiate a vault and wallet creation workflow.
 * The network and provider details are resolved by the consumer based on environment.
 */
export type VaultCreationRequest = {
  period: number; // The investment period.
  strategy: StrategyType; // The chosen risk profile.
  idempotencyKey?: string; // Optional idempotency key for deduplication.
};

/**
 * VaultCreationResponse Type
 *
 * Returned immediately after the event is successfully published.
 * Indicates that the process has been queued for execution.
 */
export type VaultCreationResponse = {
  success: boolean; // True if the event was accepted by the stream.
};

/**
 * VaultImplementation Class
 *
 * Encapsulates the business logic for the vaults domain.
 * This implementation acts as a gateway, validating requests and offloading
 * the actual infrastructure-heavy operations to async workers via Kafka.
 */
export class VaultImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  /**
   * Initializes the VaultImplementation.
   *
   * @param mode The execution mode (e.g., GraphQL).
   * @param context The application context.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    // Retrieve the Prisma client from the database dependency.
    this.prisma = this.context.database!.getClient();
  }

  /**
   * Calculates the startedAt and unlockAt timestamps based on the period.
   *
   * @param period The investment period in years.
   * @returns An object containing startedAt and unlockAt ISO strings.
   */
  public calculateTimestamps(period: number) {
    const now = DateTime.now();
    const startedAt = now.toISO();
    const unlockAt = now.plus({ years: period }).toISO();

    if (!startedAt || !unlockAt) {
      throw new Error('Failed to calculate timestamps');
    }

    return { startedAt, unlockAt };
  }

  /**
   * Creates a vault record for a user.
   *
   * @param userId The ID of the user.
   * @param walletId The local wallet ID assigned to the vault.
   * @param params Parameters for the vault (period, strategy, timestamps).
   * @returns The created vault record.
   */
  public async createVaultRecord(userId: string, walletId: string, params: VaultParams) {
    // Resolve the strategy record for the given strategy type.
    const strategyRecord = await this.prisma.strategies.findFirst({
      where: { type: params.strategy as StrategyType },
    });

    if (!strategyRecord) {
      throw new Error(`Strategy ${params.strategy} not found`);
    }

    // Create the new vault record.
    const vault = await this.prisma.vaults.create({
      data: {
        userId,
        walletId,
        strategyId: strategyRecord.id,
        period: params.period,
        strategy: params.strategy as StrategyType,
        startedAt: new Date(params.startedAt),
        unlockAt: new Date(params.unlockAt),
      },
    });

    this.context.logger.info({ vaultId: vault.id }, 'Created new vault record');

    return vault;
  }

  /**
   * Retrieves the investment vault details for the current authenticated user.
   *
   * HOW IT WORKS:
   * 1. Identifies the user from the secure session context.
   * 2. Queries the 'Vaults' table for the user's specific investment record.
   * 3. Returns the vault object if found, otherwise null.
   *
   * @returns A promise resolving to the Vaults record or null.
   */
  public async getVaultDetails(): Promise<Vaults | null> {
    // Extract the authenticated user ID.
    const userId = this.context.currentUser?.id;

    if (!userId) {
      // If no user is logged in, we cannot retrieve vault details.
      return null;
    }

    // Perform the database lookup.
    // Each user currently has a primary investment vault defining their strategy.
    const vault = await this.prisma.vaults.findFirst({
      where: {
        userId,
      },
    });

    if (!vault) {
      // If no vault record exists for this user, return null to signify no active strategy.
      return null;
    }

    // Return the found vault object.
    return vault;
  }

  /**
   * Initiates the creation of a new custodial wallet and investment vault.
   *
   * HOW IT WORKS:
   * 1. Validates that an authenticated user is performing the request.
   * 2. Validates incoming parameters using Zod and 'validateInput'.
   * 3. Generates a unique idempotency key to prevent duplicate creation on retries.
   * 4. Publishes a 'Creation' event to the Kafka entrypoint topic with period and strategy.
   * 5. Returns a success status indicating the request is being processed.
   *
   * @param params Parameters for the new vault.
   * @returns A promise resolving to the publication status or null if unauthenticated.
   */
  async createVault(params: VaultCreationRequest): Promise<VaultCreationResponse | null> {
    // Log the request for traceability.
    this.context.logger.debug({ params }, 'Initiating vault creation...');

    // Extract the current user from the context.
    // Vault creation is a protected operation and requires a valid session.
    const userId = this.context.currentUser?.id;

    if (!userId) {
      // If the user is not authenticated, we return null.
      // The gateway/resolver will handle this according to its own logic.
      return null;
    }

    // 1. Validate incoming parameters against the Zod schema.
    // This ensures data integrity before the message hits the event stream.
    const validatedParams = (await validateInput(ValidatorMode.GraphQL, CreateVaultValidation, params)) as VaultCreationRequest;

    this.context.logger.debug('Parameters validated, preparing message...');

    // Use the provided idempotency key or generate a unique one for this specific request.
    // This allows the downstream consumer to deduplicate messages in case of Kafka retries.
    const idempotencyKey = validatedParams.idempotencyKey || generateUUID();

    // Publish the creation request to the data stream.
    // We offload this to Kafka to ensure high availability and prevent blocking the API
    // while waiting for the KMS provider to generate keys.
    await this.context.dataStreaming?.publish({
      topic: walletEntrypointTopic,
      schemaName: walletEntrypointSchema,
      payload: {
        period: validatedParams.period,
        strategy: validatedParams.strategy,
      },
      // Enrich the message with essential metadata for tracking and idempotency.
      metadata: {
        user_id: userId as string,
        idempotency_key: idempotencyKey,
      },
    });

    this.context.logger.info({ userId, idempotencyKey }, 'Vault creation event published');

    return {
      success: true,
    };
  }
}
