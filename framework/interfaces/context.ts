// Application imports
import { IConfiguration } from '@config/configuration'; // Global configuration interface.
import { IKafkaConsumer } from '@framework/interfaces/consumer'; // Interface for message streaming.
import { ICurrentUser } from '@framework/interfaces/current-user'; // Interface for the authenticated user.
import { IDatabase } from '@framework/interfaces/database'; // Interface for the SQL database wrapper.
import { IInternationalization } from '@framework/interfaces/i18n'; // Interface for localization.
import { IMemoryDatabase } from '@framework/interfaces/memory'; // Interface for Redis/KV store.

// Module imports
import { IDataLoaders } from '@shared/helpers/dataloaders'; // Interface for GraphQL DataLoaders.
import { IPaymentRailsProvider } from '@shared/adapters/payment-rails/interface'; // Interface for the Payment Rails provider.
import { IIdentityProvider } from '@shared/adapters/identity/interface'; // Interface for the Identity provider.
import { RedisPubSub } from 'graphql-redis-subscriptions'; // PubSub for GraphQL subscriptions.
import pino from 'pino/pino'; // Logger type.
import { CronJobCheckpoint } from '@framework/helpers/cronjob-checkpoint'; // Checkpoint helper for cron jobs.

/**
 * Context Type
 *
 * Represents the global state and dependency injection container available to:
 * - GraphQL Resolvers
 * - REST Handlers
 * - Cron Jobs
 * - Kafka Consumers
 *
 * It acts as the single source of truth for request-scoped (or execution-scoped) data.
 */
export type Context = {
  /**
   * The immutable application configuration.
   */
  config: IConfiguration;

  /**
   * Structured logger instance.
   * In request scopes, this is typically a child logger enriched with request IDs.
   */
  logger: pino.Logger;

  // --- Optional Dependencies ---
  // These are populated based on the service type (GraphQL vs REST vs Worker)
  // or lazy-loaded during execution.

  /**
   * Internationalization helper for locale-aware responses.
   */
  i18n?: IInternationalization;

  /**
   * Wrapper for the primary SQL database (Prisma).
   */
  database?: IDatabase;

  /**
   * Wrapper for the in-memory store (Redis/DragonflyDB).
   * Used for caching, rate limiting, and idempotency.
   */
  memoryDatabase?: IMemoryDatabase;

  /**
   * Interface for publishing and consuming async events.
   */
  dataStreaming?: IKafkaConsumer;

  /**
   * Redis-based PubSub for handling GraphQL Subscriptions (WebSockets).
   */
  pubSub?: RedisPubSub;

  /**
   * Request-scoped DataLoaders for efficient N+1 query handling in GraphQL.
   * Re-created for every request.
   */
  dataLoaders?: IDataLoaders;

  /**
   * Payment Rails data management provider.
   */
  paymentRailsProvider?: IPaymentRailsProvider;

  /**
   * Identity verification provider.
   */
  identityProvider?: IIdentityProvider;

  /**
   * The authenticated user context (if a token was provided and verified).
   */
  currentUser?: ICurrentUser;

  /**
   * Unique ID for tracing the request/execution across logs.
   */
  requestId?: string;

  /**
   * Helper for persisting progress of long-running cron jobs.
   */
  cronJobCheckpoint?: CronJobCheckpoint;
};
