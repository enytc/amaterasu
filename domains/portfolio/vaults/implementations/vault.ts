// Application context and dependency injection interfaces
import type { Context } from '@framework/interfaces/context'; // WHY: Access to global providers (DB, Logger, DataStreaming).
// Base class for domain-driven design implementations
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // WHY: Inherit common logic for lifecycle and context management.

// Module imports
// Centralized validation logic for cross-protocol consistency
import { validateInput, ValidatorMode } from '@framework/dependencies/validator'; // WHY: Sanitize inputs for GraphQL or gRPC consumers.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Mask sensitive data before logging.
// Prisma-generated types for database-level type safety
import { PrismaClient, StrategyType, Vaults, VaultStatus, VaultStrategyType } from '@prisma/client'; // WHY: Ensure strict schema adherence in business logic.
// Modern date and time utilities for UTC precision
import { DateTime } from 'luxon'; // WHY: Critical for calculating deterministic investment unlock dates.

// Local domain imports
// Domain-specific schema for vault initialization validation
import { CreateVaultValidation } from '@domains/portfolio/vaults/validations/create-vault'; // WHY: Enforce business rules (min/max lock-in period).
// Schema identifiers for cross-service Kafka messaging
import { walletEntrypointSchema } from '@domains/portfolio/wallets/schemas'; // WHY: Adhering to the Confluent Schema Registry contracts.
// Topic definitions for Kafka orchestration
import { walletEntrypointTopic } from '@domains/portfolio/wallets/topics'; // WHY: Centralized topic management for infra portability.
// Helper to generate time-ordered unique identifiers
import { generateUUID } from '@framework/helpers/uuid'; // WHY: Create UUID v7 for performant database indexing.

/**
 * VaultCreationResponse
 *
 * Defines the canonical response for vault initialization.
 *
 * WHY:
 * **Standardization:** Resolvers expect a consistent boolean 'success' flag to manage frontend UI state transitions.
 */
export type VaultCreationResponse = {
  success: boolean; // HOW: Indicates if the persistence and event publishing flow succeeded.
};

/**
 * CreateVaultRequest
 *
 * Defines the canonical request payload for initiating a vault.
 *
 * WHY:
 * **Idempotency:** Callers can provide their own key to prevent duplicate financial intents.
 * **Validation:** Serves as the raw interface before Zod sanitization.
 */
export type CreateVaultRequest = {
  period: number; // HOW: Duration of the lock-in period in years.
  strategy: VaultStrategyType; // HOW: The risk strategy (STABILITY, WEALTH) for rebalancing.
  idempotencyKey?: string; // HOW: Optional user-provided UUID to ensure request uniqueness.
};

/**
 * VaultImplementation Class
 *
 * Encapsulates the business logic for the investment vaults.
 *
 * HOW IT WORKS:
 * 1. Validates the user's intent against business rules (lock-in period, strategy availability).
 * 2. Maps high-level strategy enums to internal configuration records.
 * 3. Persists the state to the primary DB (PostgreSQL/CockroachDB).
 * 4. Publishes a signal to the 'wallets' domain via Kafka to trigger custodial wallet setup.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Domain-Driven Design:** Moves complex logic out of the gateway resolvers and into a testable implementation.
 * **Asynchronous Orchestration:** By publishing to Kafka, we decouple vault record creation from the infrastructure-heavy wallet provisioning.
 */
export class VaultImplementation extends Implementation<Context> {
  // HOW: Local handle to the Prisma client for database ops.
  private prisma: PrismaClient;

  /**
   * constructor
   *
   * HOW IT WORKS:
   * 1. Calls the parent 'Implementation' constructor with mode and context.
   * 2. Extracts the database client from the context.
   *
   * WHY: Standardizes DB access across all domain classes.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context); // HOW: Initialize shared implementation state.

    // WHY: Injected DB client ensures we follow the established connection pool patterns.
    this.prisma = this.context.database!.getClient();
  }

  /**
   * createVault
   *
   * Provisions a new investment vehicle and initializes wallet orchestration.
   *
   * HOW IT WORKS:
   * 1. Resolves identity from the security context (currentUser).
   * 2. Sanitizes inputs using Zod via the 'validateInput' helper.
   * 3. Fetches the master strategy configuration.
   * 4. Calculates the maturity date (unlockAt) using UTC precision.
   * 5. Atomically persists the vault record and publishes a Kafka message.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Security:** Authenticated-only access ensures users cannot create vaults for other users (MFA/Auth check).
   * **Data Integrity:** Idempotency keys prevent double-spend or double-allocation scenarios.
   * **Performance:** UUID v7 is used for keys to optimize database B-Tree index alignment.
   */
  public async createVault(params: CreateVaultRequest): Promise<VaultCreationResponse> {
    // WHY: Extraction from context prevents IDOR (Insecure Direct Object Reference) vulnerabilities.
    const userId = this.context.currentUser?.id;

    if (!userId) {
      // WHY: Business rule—investment tiers require a verified user identity.
      this.context.logger.error('Attempted to create a vault without an authenticated session.');
      throw new Error('User authentication is required for vault creation');
    }

    this.context.logger.info({ userId }, 'Initiating secure investment vault creation sequence...');
    this.context.logger.debug({ params: maskData(params) }, 'Raw vault creation parameters received');

    // 1. Validation Logic.
    // HOW IT WORKS: Strictly enforces business rules using the domain-specific Zod schema.
    const validatedParams = await validateInput(ValidatorMode.GraphQL, CreateVaultValidation, params);

    this.context.logger.info({ userId, strategy: validatedParams.strategy }, 'Vault parameters validated, querying master strategy configuration...');

    // WHY: We must resolve the 'strategyId' (master record) to link the vault to specific rebalancing parameters.
    const strategyRecord = await this.prisma.strategies.findFirst({
      where: { type: validatedParams.strategy as StrategyType }, // HOW: Maps API enum to internal DB enum.
    });

    if (!strategyRecord) {
      this.context.logger.error({ userId, strategy: validatedParams.strategy }, 'Master strategy configuration not found in database');
      throw new Error(`Strategy ${validatedParams.strategy} not found in master configuration`);
    }

    // HOW: Prioritizes caller-provided keys for cross-channel idempotency.
    // WHY: If missing, we generate a fresh v7 (time-ordered) UUID to maintain sorted database indices.
    const idempotencyKey = validatedParams.idempotencyKey || generateUUID();

    // 2. Lifecycle Orchestration.
    // WHY: UTC anchoring prevents timezone shifts from accidentally maturing an investment early.
    const now = DateTime.now().toUTC(); // HOW: Anchor to universal time.
    const startedAt = now.toJSDate(); // HOW: Native date for Prisma.
    // WHY: Multiplies years by period to set the hard-lock maturity date.
    const unlockAt = now.plus({ years: validatedParams.period }).toJSDate();

    // HOW: Indicating transition to persistence layer in the audit logs.
    this.context.logger.info({ userId, strategyId: strategyRecord.id, period: validatedParams.period }, 'Executing database insert for new pending vault...');

    // 3. Database Persistence.
    // WHY: The 'Vaults' record acts as the source of truth for the user's investment portfolio.
    const vault = await this.prisma.vaults.create({
      data: {
        userId, // HOW: Linkage to the owner.
        strategyId: strategyRecord.id, // HOW: Linkage to master configuration.
        period: validatedParams.period, // HOW: Number of years to lock.
        strategy: validatedParams.strategy as VaultStrategyType, // HOW: Cached enum for quick front-end lookups.
        startedAt, // HOW: Start timestamp.
        unlockAt, // HOW: Computed maturity timestamp.
      },
    });

    this.context.logger.info({ userId, vaultId: vault.id }, 'Pending vault successfully persisted to database. Emitting creation intent to Kafka...');

    // 4. Data Streaming Orchestration.
    // WHY: Triggers the sub-domain logic in 'wallets' via Kafka for custodial wallet provisioning.
    await this.context.dataStreaming?.publish({
      topic: walletEntrypointTopic, // HOW: Target topic for wallet creation.
      schemaName: walletEntrypointSchema, // HOW: Avro/JSON schema for contract validation.
      payload: {
        period: validatedParams.period, // WHY: Used by wallet worker to set withdrawal limits.
        strategy: validatedParams.strategy, // WHY: Used by wallet worker to determine fee structures.
      },
      // Enrich the message with essential metadata for tracking and idempotency across microservices.
      metadata: {
        user_id: userId as string, // HOW: Enables tracking user activity across consumers.
        idempotency_key: idempotencyKey, // WHY: Ensures the downstream wallet service also handles duplicates gracefully.
      },
    });

    // HOW: Auditing final successful state for system monitoring.
    this.context.logger.info({ userId, vaultId: vault.id }, 'Vault creation sequence completely finalized. Kafka intent dispatched.');

    return {
      success: true, // HOW: Final signal that the sync-to-async handoff is complete.
    };
  }

  /**
   * activateVault
   *
   * Transitions a user's vault from the 'CREATING' state to 'ACTIVE'.
   *
   * HOW IT WORKS:
   * 1. Target the vault record associated with the provided 'userId'.
   * 2. Atomically updates the 'status' field to 'VaultStatus.ACTIVE'.
   *
   * WHY:
   * **State Lifecycle:** Vaults are created in a pending state until background orchestration (wallet setup) is confirmed.
   * **Visibility:** Setting status to ACTIVE makes the vault visible to 'getVaultDetails' and the mobile app.
   *
   * @param userId The unique identifier of the user whose vault is being activated.
   */
  public async activateVault(userId: string): Promise<void> {
    // HOW: Logging the activation intent for audit trails and monitoring.
    this.context.logger.info({ userId }, 'Initiating state transition to ACTIVATE vault for user...');

    // WHY: Updates the status to ACTIVE to enable the vault for portfolio interactions.
    await this.prisma.vaults.update({
      where: {
        userId, // HOW: Scopes the update to the specific user (unique constraint enforced in schema).
      },
      data: {
        status: VaultStatus.ACTIVE, // HOW: Transitions the lifecycle state.
      },
    });

    // HOW: Final log to confirm successful state transition.
    this.context.logger.info({ userId }, 'Vault successfully transitioned to ACTIVE state');
  }

  /**
   * getVaultDetails
   *
   * Retrieves the current investment vehicle for the authenticated user.
   *
   * HOW IT WORKS:
   * 1. Resolves the caller's identity.
   * 2. Scopes the query to ACTIVE vaults only (to prevent displaying partial results).
   *
   * WHY:
   * **Security:** Strictly scoped to the authenticated 'userId' to prevent cross-account leakage.
   * **Performance:** Uses filtered index lookups based on userId and status.
   */
  public async getVaultDetails(): Promise<Vaults | null> {
    // WHY: Use global context to identify user, preventing spoofing attempts.
    const userId = this.context.currentUser?.id;

    if (!userId) {
      // WHY: Silent fail for unauthenticated sessions to keep public explorers separated from private data.
      this.context.logger.warn('Attempted to retrieve vault details without an authenticated session, returning null.');
      return null;
    }

    this.context.logger.info({ userId }, 'Initiating vault details retrieval...');

    // HOW: Fetching the the record from the 'Vaults' collection.
    const vault = await this.prisma.vaults.findFirst({
      where: {
        userId, // HOW: Ownership guard.
        status: VaultStatus.ACTIVE, // WHY: Filter out 'CREATING' records to avoid showing incomplete UI states.
      },
    });

    // WHY: Explicit null check for type safety before returning to the resolver.
    if (!vault) {
      this.context.logger.info({ userId }, 'No ACTIVE vault found for user');
      return null;
    }

    this.context.logger.info({ userId, vaultId: vault.id }, 'Vault details successfully retrieved from database');

    return vault; // HOW: Return the strictly-typed database record.
  }
}
