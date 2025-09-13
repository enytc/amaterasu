// Application imports
import config from '@config/configuration';
import { NodeCron } from '@node_modules/node-cron/dist/cjs/node-cron';

// Module imports
const Sentry = require('@sentry/node');
const { nodeProfilingIntegration } = require('@sentry/profiling-node');

export const initializeErrorReporter = () => {
  // Ensure to call this before requiring any other modules!
  Sentry.init({
    dsn: config.framework.sentry.dsn,
    environment: config.environment.name,
    // Adds request headers and IP for users, for more info visit:
    // https://docs.sentry.io/platforms/javascript/guides/node/configuration/options/#sendDefaultPii
    sendDefaultPii: true,
    //  profiling
    integrations: [
      // Add our Profiling integration
      nodeProfilingIntegration(),
    ],
    //  profiling
    //  performance
    // Set tracesSampleRate to 1.0 to capture 100%
    // of transactions for tracing.
    // We recommend adjusting this value in production
    // Learn more at
    // https://docs.sentry.io/platforms/javascript/guides/node/configuration/options/#tracesSampleRate
    tracesSampleRate: 1.0,
    //  performance
    //  profiling
    // Set profilesSampleRate to 1.0 to profile 100%
    // of sampled transactions.
    // This is relative to tracesSampleRate
    // Learn more at
    // https://docs.sentry.io/platforms/javascript/guides/node/configuration/options/#profilesSampleRate
    profilesSampleRate: 1.0,
    //  profiling
    //  logs
    // Enable logs to be sent to Sentry
    enableLogs: true,
    //  logs
  });
};

export const flushErrors = async () => {
  await Sentry.flush();
};

export const setupRequestHandler = (app: any) => {
  Sentry.setupExpressErrorHandler(app);
};

export const captureException = (error: unknown, metadata: Record<string, any> = {}): string | null => {
  Sentry.withScope((scope: any) => {
    scope.setExtra('service_name', config.framework.service.name);

    scope.setExtra('service_type', config.framework.service.type);

    if (metadata.metadata) {
      scope.setExtras(metadata.metadata);
    }

    if (metadata.userID) {
      scope.setUser({ id: metadata.userID });
    }
  });

  return Sentry.captureException(error);
};

export const wrapCronJob = (cron: NodeCron): NodeCron => {
  return Sentry.cron.instrumentNodeCron(cron);
};

export const createCronJobCheckIn = (slug: string): string => {
  const checkInId = Sentry.captureCheckIn({
    monitorSlug: slug,
    status: 'in_progress',
  });

  return checkInId;
};

export const markCronJobAsSuccess = (slug: string, checkInId: string) => {
  Sentry.captureCheckIn({
    checkInId,
    monitorSlug: slug,
    status: 'ok',
  });
};

export const markCronJobAsFailed = (slug: string, checkInId: string) => {
  Sentry.captureCheckIn({
    checkInId,
    monitorSlug: slug,
    status: 'error',
  });
};
