/**
 * @file RestServer.ts
 * @description Mission-critical Hono.js server optimized for high-performance webhook ingestion.
 * Features distributed rate limiting, robust graceful shutdown, and advanced observability.
 */

// Application imports
import config from '@config/configuration'; // Global config.
import { createMemoryDatabase } from '@framework/dependencies/memory'; // Redis wrapper.
import { IKafkaConsumer } from '@framework/interfaces/consumer'; // Kafka interface.
import { Context } from '@framework/interfaces/context'; // App context.
import { createPublisher } from '@framework/kafka/consumer'; // Kafka publisher factory.
import { createDependencies } from '@shared/dependencies'; // Domain dependencies.

// Module imports
import { captureException, flushErrors } from '@framework/dependencies/error-reporter'; // Sentry.
import { getHealthStatus } from '@framework/rest/health-check'; // Health check handler.
import { rateLimiter } from '@framework/rest/middlewares/rate-limit'; // Custom rate limiter.
import { maskData } from '@framework/helpers/mask-data'; // Data masking helper.
import { serve, ServerType } from '@hono/node-server'; // Node.js adapter for Hono.
import { glob } from 'glob'; // File globbing.
import { Hono, Context as RequestContext } from 'hono'; // Core Hono.
import { bodyLimit } from 'hono/body-limit'; // Middleware: Body size.
import { compress } from 'hono/compress'; // Middleware: Gzip/Brotli.
import { cors } from 'hono/cors'; // Middleware: CORS.
import { createFactory } from 'hono/factory'; // Hono factory for typing.
import { HTTPException } from 'hono/http-exception'; // Error types.
import { requestId } from 'hono/request-id'; // Middleware: Request ID.
import { secureHeaders } from 'hono/secure-headers'; // Middleware: Security headers.
import { timeout } from 'hono/timeout'; // Middleware: Timeout.
import { trimTrailingSlash } from 'hono/trailing-slash'; // Middleware: URL normalization.
import { createClient, RedisClientType } from 'redis'; // Redis client.

/**
 * @class RestServer
 * @description High-performance REST server built on Hono.js.
 * Engineered for mission-critical webhook reception where low latency and high availability are paramount.
 */
class RestServer {
  private readonly context: Context;
  private readonly publisher: IKafkaConsumer;
  private readonly app: Hono;
  private server!: ServerType;
  private rateLimitClient?: RedisClientType;

  /**
   * Initializes the Hono application with a strict middleware pipeline.
   * @param context The global application context.
   * @param publisher Kafka publisher for event streaming.
   */
  constructor(context: Context, publisher: IKafkaConsumer) {
    this.context = context;
    this.publisher = publisher;

    /**
     * Hono is used for its extreme performance and small overhead,
     * which is ideal for high-throughput webhook endpoints.
     */
    this.app = new Hono();

    this.setupMiddlewares();
    this.setupBaseRoutes();
  }

  /**
   * Configures the global middleware stack.
   * The order is optimized for security and performance.
   */
  private setupMiddlewares() {
    // 1. Traceability: Assign a unique ID to every request first.
    // This ID follows the request through logs, Sentry, and downstream Kafka messages.
    this.app.use('*', requestId({ headerName: 'X-Request-ID' }));

    // 2. Performance: Compress responses early in the chain to save bandwidth.
    this.app.use('*', compress());

    // 3. Security: Set hardening headers (HSTS, CSP, XSS protection, etc.) to prevent common web attacks.
    this.app.use('*', secureHeaders());

    // 4. Sanitization: Normalize URLs by removing trailing slashes for consistency.
    this.app.use('*', trimTrailingSlash());

    // 5. Resource Protection: Enforce strict body size limits.
    // Webhooks payloads are typically small. Large bodies often indicate attacks or misconfiguration.
    this.app.use('*', bodyLimit({ maxSize: 1024 * 1024 })); // Strict 1MB limit.

    // 6. Cross-Origin: Restricted to configured origins (important if accessed from browsers).
    this.app.use('*', cors({ origin: config.gateway.cors.origin }));

    // 7. Reliability: Enforce request timeouts.
    // Prevents slow handlers from tying up connections indefinitely.
    this.app.use('*', timeout(config.core.environment.timeout));

    /**
     * 8. Observability: Structured logging middleware.
     * Captures request details (method, path, status, duration, IP) for every call.
     * Skips noiseless paths like health checks to keep logs clean.
     */
    this.app.use('*', async (c: RequestContext, next) => {
      // Skip logging for noiseless paths
      if (c.req.path === '/favicon.ico' || c.req.path === '/healthz') {
        return await next();
      }

      // Log detailed request data at debug level
      try {
        const body = await c.req.json().catch(() => ({}));
        this.context.logger.debug(
          {
            headers: maskData(c.req.header()),
            body: maskData(body),
          },
          'Incoming REST Request Payload',
        );
      } catch {
        // Ignore JSON parsing errors for debug logging
      }

      const start = Date.now();
      await next();
      const end = Date.now();

      this.context.logger.info(
        {
          method: c.req.method,
          path: c.req.path,
          status: c.res.status,
          duration: `${end - start}ms`,
          request_id: c.get('requestId'),
          ip: c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'unknown',
        },
        `[REST] ${c.req.method} ${c.req.path}`,
      );
    });
  }

  /**
   * Sets up fundamental infrastructure routes.
   */
  private setupBaseRoutes() {
    this.app.get('/healthz', (c) => getHealthStatus(c));
  }

  /**
   * Dynamically registers routes from the gateway's routes directory.
   * Allows for a modular architecture where routes are defined in separate files.
   */
  public async registerRoutes(): Promise<void> {
    const routes: Array<string> = await glob(`${process.cwd()}/gateways/${config.gateway.name}/routes/*.ts`);

    this.context.logger.info('Registering REST routes...');

    for (const routePath of routes) {
      const Route = await import(routePath);
      const route = new Route.default(this.context);

      // Pre-register Avro schemas for Kafka streaming.
      // This is an optimization: ensures schemas are cached in the registry on startup,
      // avoiding latency spikes on the first request.
      await this.publisher.registerSchemas(route.useSchemas);

      const factory = createFactory();
      const middlewares: Array<ReturnType<typeof factory.createMiddleware>> = [];

      // Inject route-specific middlewares via Hono's factory pattern.
      for (const middlewarePath of route.useMiddlewares) {
        const Middleware = await import(middlewarePath);
        middlewares.push(
          factory.createMiddleware(async (c, next) => {
            return await Middleware.default(this.context, c, next);
          }),
        );
      }

      // Handler assembly: Middlewares -> Controller logic.
      const handlers = factory.createHandlers(...(middlewares as [any]), async (c: RequestContext) => {
        return await route.handler(this.context, c);
      });

      this.app.on(route.method, route.path, ...handlers);

      this.context.logger.info(`Route registered: [${route.method}] ${route.path}`);
    }
  }

  /**
   * Global Error Orchestration.
   * Ensures zero-leakage of internal details in production while maintaining high observability.
   */
  public configureErrorHandling(): void {
    this.app.onError((err, c) => {
      this.context.logger.error(err, 'Rest Server Exception');

      if (err instanceof HTTPException) {
        return c.json(
          {
            error: err.message,
            code: 'HTTP_EXCEPTION',
          },
          err.status as any,
        );
      }

      // Report unexpected errors to Sentry
      const errorID = captureException(err, {
        transactionName: `REST Error: ${c.req.method} ${c.req.path}`,
        tags: {
          http_method: c.req.method,
          http_path: c.req.path,
        },
        contexts: {
          'Execution Details': {
            whatsHappening: "The REST gateway's global default HTTP error handler caught an exception that fell through the standard routing logic and webhooks validation.",
            expectedOutcome:
              'The incoming HTTP request should have been routed correctly, validated by middleware schemas, processed by the controller/domain logic, and successfully returned an HTTP 2xx response acknowledging the payload.',
            possibleCauses:
              '1. Malformed webhook payload causing parsing failure. 2. Unhandled domain exception during webhook processing. 3. Third-party provider sending unexpected data types. 4. Redis rate-limiter or cache failure.',
          },
        },
        extra: {
          headers: c.req.header(),
          query: c.req.query(),
        },
      });

      // Return generic 500 to client
      return c.json(
        {
          error: 'Internal Server Error',
          code: 'INTERNAL_SERVER_ERROR',
          error_id: errorID,
        },
        500,
      );
    });

    this.app.notFound((c) => c.json({ error: 'Endpoint Not Found', code: 'NOT_FOUND' }, 404));
  }

  /**
   * Starts the Hono server and initializes production-only infrastructure (Redis Rate Limiting).
   */
  public async start(): Promise<ServerType> {
    const host = config.core.network.host;
    const port = config.core.network.port;

    // Initialize distributed rate limiting for production.
    if (config.core.environment.isProd) {
      this.rateLimitClient = createClient({
        url: config.data.redis.rateLimit,
      });

      this.rateLimitClient.on('error', (err) => this.context.logger.error(err, 'Rate Limit Redis Error'));

      await this.rateLimitClient.connect();
      this.context.logger.info('Connected to Rate Limit Redis (REST)');

      /**
       * Apply distributed rate limit to all routes.
       * Webhooks are prone to spikes (e.g. huge batch events); distributed limiting ensures
       * the cluster is protected even if load balancing isn't perfectly even.
       */
      this.app.use(
        '*',
        rateLimiter({
          windowMs: 15 * 60 * 1000,
          max: 500, // Higher default limit for webhooks, adjustable per needs.
          client: this.rateLimitClient,
        }),
      );
    }

    // Start the node-server adapter
    this.server = await new Promise<ServerType>((resolve, reject) => {
      try {
        const server = serve({ fetch: this.app.fetch, port }, () => resolve(server));
      } catch (err) {
        reject(err);
      }
    });

    this.context.logger.info(`REST Server ready at http://${host}:${port}`);

    return this.server;
  }

  /**
   * Implements a clean graceful shutdown sequence.
   * Stops accepting new connections and closes Redis.
   */
  public async stop(): Promise<void> {
    this.context.logger.info('Stopping REST server...');

    if (this.server) {
      if (this.rateLimitClient) {
        await this.rateLimitClient.quit();
      }

      return await new Promise<void>((resolve, reject) => {
        this.server.close((err?: Error) => {
          if (err) {
            this.context.logger.error(err, 'Error closing HTTP server');
            reject(err);
          } else {
            this.context.logger.info('REST server stopped successfully');
            resolve();
          }
        });
      });
    }
  }

  public getApp(): Hono {
    return this.app;
  }
}

/**
 * REST Server Factory.
 * Manages the full lifecycle of the REST gateway and its dependencies.
 */
export const createRestServer = async (context: Context): Promise<RestServer> => {
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Infrastructure setup: DB, Redis, Kafka
  await context.database?.connect();

  const memoryDatabase = createMemoryDatabase(context, config.data.redis.webhooks);
  await memoryDatabase.connect();

  const publisher = await createPublisher(context);
  await publisher.connectPublisher();

  context = { ...context, dataStreaming: publisher, memoryDatabase };

  const restServer = new RestServer(context, publisher);

  await restServer.registerRoutes();
  restServer.configureErrorHandling();

  let isShuttingDown = false;

  /**
   * MISSION CRITICAL: Graceful Shutdown handler.
   * Ensures that when the pod is killed (SIGINT/SIGTERM), we finish processing current requests
   * and close connections cleanly.
   */
  const gracefulShutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    context.logger.info(`Received ${signal}. Draining REST server...`);

    // Guard against hanging processes
    const forceExit = setTimeout(() => {
      context.logger.error('Shutdown timed out, forcing exit');
      process.exit(1);
    }, 10000);

    try {
      await restServer.stop();
      await publisher.disconnectPublisher();
      await memoryDatabase.disconnect();
      await context.database?.disconnect();
      await deps.close();
      await flushErrors(); // Ensure Sentry errors are sent

      clearTimeout(forceExit);
      context.logger.info('REST server shutdown complete');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Error during Rest server shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return restServer;
};
