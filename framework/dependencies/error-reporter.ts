// Module imports
import * as Sentry from '@sentry/node'; // Core Sentry Node.js SDK for error reporting and distributed tracing.
import { nodeProfilingIntegration } from '@sentry/profiling-node'; // Sentry integration to enable function-level performance profiling.

// Application imports
import config from '@config/configuration'; // Global centralized configuration store for the entire application.
import { NodeCron } from '@node_modules/node-cron/dist/cjs/node-cron'; // Type definition for node-cron to ensure type safety in cron wrappers.
import pino from 'pino'; // Fast, low-overhead JSON logger for internal framework observability.

// Shared Constants
// Cache the production flag to avoid repeated nested object lookups during high-frequency error reporting.
// WHY: High-throughput applications require minimal overhead; caching this flag prevents unnecessary object traversal.
const isProd = config.core.environment.isProd;

// Initialize a dedicated logger instance specifically for the error reporter module.
// WHY: We want internal error-reporter logs to be distinct from domain logs and respect the global observability log level.
const logger = pino({ name: 'error-reporter', level: config.observability.logger.level });

/**
 * logSentryDisabled
 *
 * Helper function to log a warning when Sentry is bypassed.
 * WHY: Provides immediate feedback in local/development environments that errors are not being remotely tracked.
 */
const logSentryDisabled = () => {
  logger.info('Sentry is disabled (only enabled in production)');
};

/**
 * initializeErrorReporter
 *
 * Initializes the Sentry SDK with performance monitoring, profiling, and default integrations.
 * WHY: Must be called as early as possible in the application lifecycle to catch startup errors and patch global handlers.
 */
export const initializeErrorReporter = () => {
  if (!isProd) {
    logSentryDisabled();
    return;
  }

  // Initialize Sentry with configuration parameters.
  // WHY: We explicitly set dsn and environment to ensure events are routed to the correct project and stage in the dashboard.
  Sentry.init({
    dsn: config.observability.sentry.dsn,
    environment: config.core.environment.name,
    sendDefaultPii: true, // WHY: Enables capturing of request headers and user IP for deeper debugging context.

    integrations: [
      nodeProfilingIntegration(), // WHY: Enables low-overhead profiling to detect performance bottlenecks.
    ],

    // Performance Sampling Strategy:
    // tracesSampleRate 1.0 means we capture 100% of transactions.
    // profilesSampleRate 1.0 means we profile 100% of those transactions.
    // WHY: In development/early-stage production, we want maximum visibility.
    tracesSampleRate: 1.0,
    profilesSampleRate: 1.0,
  });
};

/**
 * flushErrors
 *
 * Flushes buffered events to Sentry's servers.
 * WHY: Critical during graceful shutdown to ensure pending errors/traces are transmitted before the process exits.
 */
export const flushErrors = async () => {
  if (!isProd) {
    logger.debug('Skipping Sentry flush (not in production)');
    return;
  }

  // Default timeout is 2000ms.
  await Sentry.flush();
};

/**
 * setupRequestHandler
 *
 * Configures Sentry's request handler for Express or Hono applications.
 * WHY: Automatically captures incoming HTTP request data to enrich error context and build distributed traces.
 *
 * @param app The Express or Hono application instance.
 */
export const setupRequestHandler = (app: any) => {
  if (!isProd) {
    logger.debug('Skipping Sentry Express request handler setup (not in production)');
    return;
  }

  // Attach Sentry's global error handler middleware.
  // WHY: This middleware catches all unhandled exceptions occurring within the routing lifecycle.
  Sentry.setupExpressErrorHandler(app);
};

// Severity Level definitions.
export type SeverityLevel = 'fatal' | 'error' | 'warning' | 'log' | 'info' | 'debug';

/**
 * CaptureExceptionMetadata
 *
 * Contract for enriching manual Sentry events.
 */
export interface CaptureExceptionMetadata {
  userId?: string; // WHY: Tracks affected users metric.
  tags?: Record<string, string>; // WHY: Enables high-performance filtering in the UI.
  extra?: Record<string, any>; // WHY: Stores arbitrary payload data for debugging.
  contexts?: Record<string, Record<string, any>>; // WHY: Renders formatted tables for specific domains.
  level?: SeverityLevel; // WHY: Allows overriding default severity.
  fingerprint?: string[]; // WHY: Custom grouping to prevent issue noise.
  transactionName?: string; // WHY: Pinpoints the specific job or route.
}

/**
 * captureException
 *
 * Manually captures an exception and transmits it to Sentry with enriched scope.
 *
 * @param error The exception object.
 * @param metadata Contextual overrides.
 * @returns The Sentry Event ID or null.
 */
export const captureException = (error: unknown, metadata: CaptureExceptionMetadata = {}): string | null => {
  if (!isProd) {
    logger.debug({ error, metadata }, 'Skipping Sentry exception capture (not in production)');
    return null;
  }

  // Open an isolated Sentry scope.
  // WHY: Ensures tags/contexts are only applied to this specific event.
  return Sentry.withScope((scope) => {
    // Apply global identifiers.
    scope.setTag('service_name', config.core.service.name);
    scope.setTag('service_type', config.core.service.type);
    scope.setTag('environment', config.core.environment.name);

    if (metadata.userId) {
      scope.setUser({ id: metadata.userId });
    }

    if (metadata.transactionName) {
      scope.setTransactionName(metadata.transactionName);
    }

    if (metadata.level) {
      scope.setLevel(metadata.level);
    }

    if (metadata.fingerprint) {
      scope.setFingerprint(metadata.fingerprint);
    }

    // Apply custom tags.
    if (metadata.tags) {
      Object.entries(metadata.tags).forEach(([key, value]) => {
        scope.setTag(key, value);
      });
    }

    // Apply structured contexts.
    if (metadata.contexts) {
      Object.entries(metadata.contexts).forEach(([name, context]) => {
        scope.setContext(name, context);
      });
    }

    // Apply arbitrary extra data.
    if (metadata.extra) {
      Object.entries(metadata.extra).forEach(([key, value]) => {
        scope.setExtra(key, value);
      });
    }

    return Sentry.captureException(error);
  });
};

/**
 * wrapCronJob
 *
 * Wraps node-cron to enable Sentry Cron Monitoring.
 * WHY: Integrates the "check-in" heartbeat automatically to detect hung or missed jobs.
 *
 * @param cron The node-cron instance.
 * @returns The instrumented cron instance.
 */
export const wrapCronJob = (cron: NodeCron): NodeCron => {
  if (!isProd) {
    logger.debug('Skipping Sentry Cron instrumentation (not in production)');
    return cron;
  }

  return Sentry.cron.instrumentNodeCron(cron);
};

/**
 * createCronJobCheckIn
 *
 * Manually starts a check-in session in Sentry.
 *
 * @param slug The monitor slug.
 * @returns Check-in ID.
 */
export const createCronJobCheckIn = (slug: string): string => {
  if (!isProd) {
    logger.debug({ slug }, 'Skipping Sentry Cron check-in (not in production)');
    return '';
  }

  // Notify "In Progress" status.
  return Sentry.captureCheckIn({
    monitorSlug: slug,
    status: 'in_progress',
  });
};

/**
 * markCronJobAsSuccess
 *
 * Marks a check-in as successfully finished.
 *
 * @param slug The monitor slug.
 * @param checkInId The ID from the start call.
 */
export const markCronJobAsSuccess = (slug: string, checkInId: string) => {
  if (!isProd) {
    logger.debug({ slug, checkInId }, 'Skipping Sentry Cron success check-in (not in production)');
    return;
  }

  Sentry.captureCheckIn({
    checkInId,
    monitorSlug: slug,
    status: 'ok',
  });
};

/**
 * markCronJobAsFailed
 *
 * Marks a check-in as failed.
 *
 * @param slug The monitor slug.
 * @param checkInId The ID from the start call.
 */
export const markCronJobAsFailed = (slug: string, checkInId: string) => {
  if (!isProd) {
    logger.debug({ slug, checkInId }, 'Skipping Sentry Cron failure check-in (not in production)');
    return;
  }

  Sentry.captureCheckIn({
    checkInId,
    monitorSlug: slug,
    status: 'error',
  });
};
