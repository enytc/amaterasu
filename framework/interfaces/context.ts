// Application imports
import { IConfiguration } from '@config/configuration'; // Import the global configuration interface to ensure type-safe access to application settings (DB URLs, API keys, etc.).
import { IKafkaConsumer } from '@framework/interfaces/consumer'; // Import the Kafka consumer interface to define the contract for asynchronous message processing.
import { ICurrentUser } from '@framework/interfaces/current-user'; // Import the current user interface to represent the identity of the authenticated agent performing the action.
import { IDatabase } from '@framework/interfaces/database'; // Import the database interface to provide a standardized wrapper around the Prisma ORM for SQL interactions.
import { IInternationalization } from '@framework/interfaces/i18n'; // Import the i18n interface to support multi-language responses and error messages.
import { IMemoryDatabase } from '@framework/interfaces/memory'; // Import the memory database interface (Redis) for high-performance caching and state management.

// Module imports
import { CronJobCheckpoint } from '@framework/helpers/cronjob-checkpoint'; // Import the cron checkpoint helper to persist the state of long-running background tasks.
import { IIdentityProvider } from '@shared/adapters/identity/interface'; // Import the identity provider interface to handle external KYC and authentication services.
import { IPaymentRailsProvider } from '@shared/adapters/payment-rails/interface'; // Import the payment provider interface to abstract interaction with external financial networks.
import { IDataLoaders } from '@shared/helpers/dataloaders'; // Import GraphQL DataLoaders to solve the N+1 query problem by batching and caching database requests.
import { RedisPubSub } from 'graphql-redis-subscriptions'; // Import the Redis-backed PubSub engine to enable scalable, real-time GraphQL subscriptions across multiple nodes.
import pino from 'pino/pino'; // Import the Pino logger type to ensure structured, high-performance logging throughout the request lifecycle.

/**
 * Context Type
 *
 * The Context is the central "Dependency Injection" container and state holder for every unit of execution in the Amaterasu ecosystem.
 *
 * HOW IT WORKS:
 * 1. It is instantiated at the beginning of every request (GraphQL/REST) or event (Kafka/Cron).
 * 2. It aggregates all required dependencies (database, logger, config) and security details (currentUser).
 * 3. It is passed as a mandatory argument to every implementation, resolver, and helper function.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Testability:** By passing all dependencies via the Context, we can easily mock them in unit tests without global state pollution.
 * 2. **Observability:** Carrying a `requestId` and a `logger` ensures that every log entry can be correlated to a specific execution trace.
 * 3. **Consistency:** A unified context ensures that business logic behaves identically regardless of whether it's triggered by an API call or a background job.
 */
export type Context = {
  /**
   * The read-only application configuration object.
   * WHY: Centralized configuration prevents hardcoding and allows for environment-specific behavior.
   */
  config: IConfiguration;

  /**
   * An instance of the Pino logger, often a child logger with request-specific metadata.
   * WHY: Enables structured logging which is essential for production monitoring and debugging.
   */
  logger: pino.Logger;

  // --- Optional Dependencies ---
  // These are optional because not every execution environment requires every dependency.
  // For example, a pure business logic unit test might not need a Kafka producer.

  /**
   * Helper for translating messages based on the user's preferred locale.
   * WHY: Supports the global nature of the application and enhances user experience.
   */
  i18n?: IInternationalization;

  /**
   * The primary SQL database client (Prisma wrapper).
   * WHY: Provides the interface for persistent data storage and complex querying.
   */
  database?: IDatabase;

  /**
   * The high-speed memory store (Redis/Dragonfly).
   * WHY: Used for tasks that require low-latency state, such as rate limiting and caching.
   */
  memoryDatabase?: IMemoryDatabase;

  /**
   * Interface for interacting with the Kafka message broker.
   * WHY: Enables asynchronous, event-driven architecture and cross-domain communication.
   */
  dataStreaming?: IKafkaConsumer;

  /**
   * Engine for handling real-time WebSocket events.
   * WHY: Required for pushing updates to clients via GraphQL subscriptions in a distributed system.
   */
  pubSub?: RedisPubSub;

  /**
   * Map of batched database loaders.
   * WHY: Critical for GraphQL performance, ensuring that common entities are fetched in a single query per request.
   */
  dataLoaders?: IDataLoaders;

  /**
   * Provider for financial transaction execution.
   * WHY: Decouples the core business logic from specific payment network implementations.
   */
  paymentRailsProvider?: IPaymentRailsProvider;

  /**
   * Provider for person/entity identification.
   * WHY: Standardizes how the system verifies users against external AML/KYC providers.
   */
  identityProvider?: IIdentityProvider;

  /**
   * The identity and roles of the user making the request.
   * WHY: Used for Authorization (RBAC) and audit logging of actions.
   */
  currentUser?: ICurrentUser;

  /**
   * A unique UUID string generated for the current execution.
   * WHY: Serves as the primary correlation ID for distributed tracing and log aggregation.
   */
  requestId?: string;

  /**
   * Object to track and resume long-running background processes.
   * WHY: Ensures that cron jobs don't re-process data in case of failures or restarts.
   */
  cronJobCheckpoint?: CronJobCheckpoint;
};
