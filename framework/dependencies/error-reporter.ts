// Module imports
import * as Sentry from '@sentry/node'; // Core Sentry Node.js SDK for error reporting and distributed tracing.
import { nodeProfilingIntegration } from '@sentry/profiling-node'; // Sentry integration to enable function-level performance profiling.

// Application imports
import config from '@config/configuration'; // Global centralized configuration store for the entire application.
import { NodeCron } from '@node_modules/node-cron/dist/cjs/node-cron'; // Type definition for node-cron to ensure type safety in cron wrappers.
import pino from 'pino'; // Fast, low-overhead JSON logger for internal framework observability.

// Cache the production flag to avoid repeated nested object lookups during high-frequency error reporting.
// WHY: High-throughput applications require minimal overhead; caching this flag prevents unnecessary object traversal.
const isProd = config.core.environment.isProd;

// Initialize a dedicated logger instance specifically for the error reporter module.
// WHY: We want internal error-reporter logs to be distinct from domain logs and respect the global observability log level.
const logger = pino({ name: 'error-reporter', level: config.observability.logger.level });

/**
 * Helper function to log a warning when Sentry is bypassed.
 * WHY: Provides immediate feedback in local/development environments that errors are not being remotely tracked.
 */
const logSentryDisabled = () => {
  // Output an informational log that Sentry is disabled because the environment is not 'production'.
  logger.info('Sentry is disabled (only enabled in production)');
};

/**
 * Initializes the Sentry SDK with performance monitoring, profiling, and default integrations.
 * WHY: Must be called as early as possible in the application lifecycle to catch startup errors and patch global handlers.
 */
export const initializeErrorReporter = () => {
  // Check if we are in a non-production environment.
  if (!isProd) {
    // If not production, log the bypass and exit early.
    logSentryDisabled();
    // Return early to prevent Sentry initialization.
    return;
  }

  // Initialize Sentry with configuration parameters.
  // Ensure this is called before requiring any other modules so Sentry can properly wrap HTTP/DB libraries!
  Sentry.init({
    // DSN (Data Source Name) tells Sentry where to send the events.
    dsn: config.observability.sentry.dsn,
    // Set the environment (e.g., 'production', 'staging') to filter events in the Sentry dashboard.
    environment: config.core.environment.name,

    // Privacy configuration: Clean PII (Personally Identifiable Information) from errors.
    // Adds request headers and IP for users if sendDefaultPii is true.
    // WHY: In financial/health contexts, this might need to be false to comply with GDPR/HIPAA. We set it to true here assuming internal compliance.
    sendDefaultPii: true,

    // Define the list of Sentry integrations to enable.
    integrations: [
      // Enable low-overhead CPU profiling to identify performance bottlenecks at the function level.
      // WHY: Helps diagnose slow code paths in production without significantly impacting throughput.
      nodeProfilingIntegration(),
    ],

    // Performance Tracing Configuration
    // Controls the percentage of transactions sent to Sentry (1.0 means 100%).
    // WHY: Currently set to 1.0 for maximum visibility. In hyper-scale production, this must be lowered (e.g., 0.01) to save quota.
    tracesSampleRate: 1.0,

    // Profiling Sampling Configuration
    // Relative to tracesSampleRate. 1.0 means profile 100% of the *sampled* transactions.
    // WHY: Correlates profiles directly with traces for complete request lifecycles.
    profilesSampleRate: 1.0,
  });
};

/**
 * Flushes buffered events to Sentry's servers.
 * WHY: Critical during graceful shutdown to ensure pending errors/traces are transmitted before the Node process exits.
 */
export const flushErrors = async () => {
  // Check if we are in a non-production environment.
  if (!isProd) {
    // Log a debug message indicating the flush was skipped.
    logger.debug('Skipping Sentry flush (not in production)');
    // Return early since Sentry is not initialized.
    return;
  }

  // Await the Sentry flush operation.
  // The default timeout is 2000ms. If the buffer takes longer to drain, it will resolve or reject accordingly.
  await Sentry.flush();
};

/**
 * Configures Sentry's request handler for Express or Hono applications.
 * WHY: Automatically captures incoming HTTP request data to enrich error context and build distributed traces.
 *
 * @param app The Express or Hono application instance.
 */
export const setupRequestHandler = (app: any) => {
  // Check if we are in a non-production environment.
  if (!isProd) {
    // Log a debug message indicating the setup was skipped.
    logger.debug('Skipping Sentry Express request handler setup (not in production)');
    // Return early.
    return;
  }

  // Attach Sentry's global error handler middleware to the provided application.
  // WHY: This middleware catches all unhandled exceptions occurring within the Express routing lifecycle.
  Sentry.setupExpressErrorHandler(app);
};

// Define standard severity levels supported by Sentry.
// WHY: Ensures type safety when overriding the default error severity level in metadata.
export type SeverityLevel = 'fatal' | 'error' | 'warning' | 'log' | 'info' | 'debug';

/**
 * Metadata interface provided when manually capturing an exception.
 * WHY: Enforces a strict, documented contract for enriching Sentry events.
 */
export interface CaptureExceptionMetadata {
  /**
   * Unique identifier of the user associated with the error.
   * WHY: Enables Sentry to track how many unique users are affected by a specific issue.
   */
  userId?: string;
  /**
   * Indexed key-value pairs for robust filtering in Sentry.
   * WHY: Tags allow lightning-fast querying in the Sentry dashboard (e.g., `tags: { queue: 'email-sender' }`).
   */
  tags?: Record<string, string>;
  /**
   * Non-indexed, arbitrary payload data attached to the event.
   * WHY: Useful for dumping unstructured state or local variables without cluttering the tag index.
   */
  extra?: Record<string, any>;
  /**
   * Structured context data mapped to Sentry Contexts (e.g., Request context, Database context).
   * WHY: Displays beautifully formatted tables in the Sentry UI for specific domains.
   */
  contexts?: Record<string, Record<string, any>>;
  /**
   * Severity level of the error (e.g., 'fatal', 'error', 'warning').
   * WHY: Allows downgrading an exception to a warning if it's an expected edge case.
   */
  level?: SeverityLevel;
  /**
   * Custom fingerprint array to override Sentry's default error grouping algorithm.
   * WHY: Forces logically similar errors with different stack traces to be grouped together.
   */
  fingerprint?: string[];
  /**
   * The transaction name or API route associated with the error.
   * WHY: Helps pinpoint exactly which endpoint or background job triggered the failure.
   */
  transactionName?: string;
}

/**
 * Manually captures an exception and transmits it to Sentry.
 * Enriches the event with explicit metadata and official Sentry scope fields.
 * WHY: Provides a centralized, intelligent, and highly contextual error reporting interface for all domain code.
 *
 * @param error The exception object (usually an Error instance).
 * @param metadata Contextual overrides (user ID, custom fields, explicit tags).
 * @returns The Sentry Event ID or null if Sentry is disabled.
 */
export const captureException = (error: unknown, metadata: CaptureExceptionMetadata = {}): string | null => {
  // Check if we are running in a production environment.
  if (!isProd) {
    // If not in production, log the error locally using Pino instead of sending it over the network.
    logger.debug({ error, metadata }, 'Skipping Sentry exception capture (not in production)');
    // Return null since no Event ID was generated.
    return null;
  }

  // Open an isolated Sentry scope.
  // WHY: Modifications to this scope (tags, contexts) only apply to this specific error, preventing cross-pollution.
  return Sentry.withScope((scope) => {
    // 1. SET GLOBAL SERVICE TAGS
    // Set the canonical service name from configuration.
    // WHY: Essential in a microservices or monorepo environment to filter errors by the emitting service.
    scope.setTag('service_name', config.core.service.name);
    // Set the service type (e.g., 'api', 'worker', 'cron').
    scope.setTag('service_type', config.core.service.type);
    // Explicitly tag the environment (though Sentry.init does this, it reinforces the scope).
    scope.setTag('environment', config.core.environment.name);

    // 2. IDENTIFY THE USER
    // If a user ID was provided, apply it to the Sentry scope.
    if (metadata.userId) {
      // WHY: Sentry tracks affected users; this powers the "Users Affected" metric in the UI.
      scope.setUser({ id: metadata.userId });
    }

    // 3. SET TRANSACTION NAME
    // Check if the developer explicitly provided a transaction name.
    if (metadata.transactionName) {
      // WHY: Associates the error with a specific route or job name (e.g., 'POST /api/v1/users').
      scope.setTransactionName(metadata.transactionName);
    }

    // 4. OVERRIDE SEVERITY LEVEL
    // Check if the developer provided a custom severity level.
    if (metadata.level) {
      // WHY: Allows marking non-critical exceptions as 'warning' or 'info' to avoid triggering PagerDuty alerts.
      scope.setLevel(metadata.level);
    }

    // 5. CUSTOM FINGERPRINTING
    // Check if a custom fingerprint array is provided.
    if (metadata.fingerprint) {
      // WHY: Useful when Sentry incorrectly groups distinct errors together, or fails to group identical errors.
      scope.setFingerprint(metadata.fingerprint);
    }

    // 6. EXPLICIT TAGS
    // Check if the developer provided explicit tags.
    if (metadata.tags) {
      // Iterate over the tags dictionary.
      Object.entries(metadata.tags).forEach(([key, value]) => {
        // Apply each tag to the scope.
        // WHY: Custom tags enable powerful ad-hoc queries in Sentry.
        scope.setTag(key, value);
      });
    }

    // 7. STRUCTURED CONTEXTS
    // Check if the developer provided structured contexts.
    if (metadata.contexts) {
      // Iterate over the contexts dictionary.
      Object.entries(metadata.contexts).forEach(([name, context]) => {
        // Apply each context to the scope.
        // WHY: Contexts are rendered as clean, isolated tables in the Sentry UI.
        scope.setContext(name, context);
      });
    }

    // 8. EXTRA PAYLOAD
    // Check if the developer provided extra payload data.
    if (metadata.extra) {
      // Iterate over the extra payload dictionary.
      Object.entries(metadata.extra).forEach(([key, value]) => {
        // Apply each extra field to the scope.
        // WHY: 'Extra' fields are searchable as raw data payloads in Sentry.
        scope.setExtra(key, value);
      });
    }

    // Finally, capture the exception using the configured scope.
    // WHY: This transmits the error, alongside all our carefully assembled context, tags, and metrics, to Sentry.
    return Sentry.captureException(error);
  });
};

/**
 * Wraps a node-cron instance to automatically enable Sentry Cron Monitoring.
 * WHY: Cron jobs often fail silently. This wrapper intercepts execution and reports successes, failures, and execution times.
 *
 * @param cron The instantiated node-cron job object.
 * @returns The instrumented cron instance.
 */
export const wrapCronJob = (cron: NodeCron): NodeCron => {
  // Check if we are running in a production environment.
  if (!isProd) {
    // If not in production, log that we are bypassing instrumentation.
    logger.debug('Skipping Sentry Cron instrumentation (not in production)');
    // Return the unmodified cron instance so it can run normally locally.
    return cron;
  }

  // Instrument the node-cron instance using Sentry's built-in wrapper.
  // WHY: Automatically manages the "in_progress", "ok", and "error" check-in lifecycle without manual code.
  return Sentry.cron.instrumentNodeCron(cron);
};

/**
 * Manually starts a check-in for a specific Cron Monitor registered in Sentry.
 * WHY: Used when `wrapCronJob` isn't feasible (e.g., custom schedulers, queue workers, external triggers).
 *
 * @param slug The unique monitor slug as defined in the Sentry Cron dashboard.
 * @returns The generated check-in ID, required to close the monitor session later.
 */
export const createCronJobCheckIn = (slug: string): string => {
  // Check if we are running in a production environment.
  if (!isProd) {
    // If not in production, log the skipped check-in.
    logger.debug({ slug }, 'Skipping Sentry Cron check-in (not in production)');
    // Return an empty string since no check-in ID was created.
    return '';
  }

  // Instruct Sentry to start a monitor session with 'in_progress' status.
  // WHY: Tells Sentry the job has started. If an 'ok' or 'error' check-in isn't received within the timeout margin, Sentry alerts for a hung job.
  const checkInId = Sentry.captureCheckIn({
    monitorSlug: slug,
    status: 'in_progress',
  });

  // Return the check-in ID.
  return checkInId;
};

/**
 * Manually marks an active check-in as successfully completed.
 * WHY: Closes the cron monitor session cleanly, registering a successful execution.
 *
 * @param slug The unique monitor slug.
 * @param checkInId The ID returned by the initial `createCronJobCheckIn` call.
 */
export const markCronJobAsSuccess = (slug: string, checkInId: string) => {
  // Check if we are running in a production environment.
  if (!isProd) {
    // If not in production, log the skipped success check-in.
    logger.debug({ slug, checkInId }, 'Skipping Sentry Cron success check-in (not in production)');
    // Return early.
    return;
  }

  // Update the existing Sentry check-in session to 'ok'.
  // WHY: Confirms the job completed its work without throwing unhandled exceptions.
  Sentry.captureCheckIn({
    checkInId,
    monitorSlug: slug,
    status: 'ok',
  });
};

/**
 * Manually marks an active check-in as failed.
 * WHY: Closes the cron monitor session with an error state, triggering any configured Sentry alerts for failed jobs.
 *
 * @param slug The unique monitor slug.
 * @param checkInId The ID returned by the initial `createCronJobCheckIn` call.
 */
export const markCronJobAsFailed = (slug: string, checkInId: string) => {
  // Check if we are running in a production environment.
  if (!isProd) {
    // If not in production, log the skipped failure check-in.
    logger.debug({ slug, checkInId }, 'Skipping Sentry Cron failure check-in (not in production)');
    // Return early.
    return;
  }

  // Update the existing Sentry check-in session to 'error'.
  // WHY: Alerts the operations team that a scheduled job failed to complete its business logic.
  Sentry.captureCheckIn({
    checkInId,
    monitorSlug: slug,
    status: 'error',
  });
};
