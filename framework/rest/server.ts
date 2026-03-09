/**
 * @file RestServer.ts
 * @description Mission-critical Hono.js server optimized for high-performance webhook ingestion.
 * Features distributed rate limiting, robust graceful shutdown, and advanced observability.
 */

// Application imports
import config from '@config/configuration'; // Global orchestration configuration for ports, timeouts, and multi-tenant namespaces.
import { createMemoryDatabase } from '@framework/dependencies/memory'; // Factory for initializing Redis-backed shared state stores.
import { IKafkaConsumer } from '@framework/interfaces/consumer'; // Interface defining the contract for high-volume message streaming.
import { Context } from '@framework/interfaces/context'; // Universal container for cross-cutting concerns (DB, Logger, Sentry).
import { createPublisher } from '@framework/kafka/consumer'; // Orchestrator for establishing secure Kafka producer connections.
import { createDependencies } from '@shared/dependencies'; // Loader for business-logic-specific dependencies and repositories.

// Module imports
import { captureException, flushErrors } from '@framework/dependencies/error-reporter'; // Sentry SDK integration for distributed crash reporting.
import { maskData } from '@framework/helpers/mask-data'; // Cryptographic masking helper for PII protection in system logs.
import { getHealthStatus } from '@framework/rest/health-check'; // Handler for Kubernetes-compatible shallow liveness probes.
import { rateLimiter } from '@framework/rest/middlewares/rate-limit'; // Security middleware for distributed DDoS and abuse protection.
import { serve, ServerType } from '@hono/node-server'; // High-performance Node.js runtime adapter for the Hono framework.
import { glob } from 'glob'; // Pattern matching engine for dynamic route discovery.
import { Hono, Context as RequestContext } from 'hono'; // Ultrafast HTTP framework optimized for Edgeweight and Webhooks.
import { bodyLimit } from 'hono/body-limit'; // Middleware to prevent resource exhaustion via large request payloads.
import { compress } from 'hono/compress'; // Middleware for Gzip/Brotli response optimization.
import { cors } from 'hono/cors'; // Cross-Origin Resource Sharing validator for multi-origin gateway access.
import { createFactory } from 'hono/factory'; // Helper for maintaining strict type safety across complex middleware chains.
import { HTTPException } from 'hono/http-exception'; // Standardized HTTP error primitives for structured REST responses.
import { requestId } from 'hono/request-id'; // Middleware to inject unique correlation IDs for end-to-end traceability.
import { secureHeaders } from 'hono/secure-headers'; // collection of hardening headers (CSP, HSTS) for web security compliance.
import { timeout } from 'hono/timeout'; // Critical middleware to prevent request stalling and connection pool saturation.
import { trimTrailingSlash } from 'hono/trailing-slash'; // URL normalizer to prevent SEO and caching fragmentation.
import { createClient, RedisClientType } from 'redis'; // Native Redis client for high-throughput state synchronization.

/**
 * ServerStatus Enum
 *
 * Defines the possible states of a server lifecycle.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **State Consistency:** Prevents race conditions or illegal transitions (e.g., starting a server that's already running).
 */
export enum ServerStatus {
  IDLE, // Server is instantiated but not listening.
  STARTING, // Server is in the process of booting dependencies and binding ports.
  RUNNING, // Server is fully operational and accepting traffic.
  STOPPING, // Server is draining connections and closing resources.
  STOPPED, // Server has completed a graceful shutdown.
  FAILED, // Server encountered a catastrophic error during lifecycle transition.
}

/**
 * RestServer
 *
 * The primary entry point for the RESTful API Gateway.
 *
 * HOW IT WORKS:
 * 1. Orchestrates the Hono.js application lifecycle.
 * 2. Manages shared infrastructure like the Kafka Producer and Redis rate limiters.
 * 3. Dynamically loads routes from the file system to enable modular domain separation.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** By wrapping Hono in a class, we can easily manage singleton dependencies (publisher, database) across the entire gateway.
 * 2. **Performance:** Hono was selected for its ultra-low latency specifically for high-throughput webhook processing.
 * 3. **Reliability:** Uses a finite state machine (ServerStatus) to ensure deterministic lifecycle transitions.
 */
class RestServer {
  private readonly context: Context;
  private readonly publisher: IKafkaConsumer;
  private readonly app: Hono;
  private server!: ServerType;
  private rateLimitClient?: RedisClientType;
  private status: ServerStatus = ServerStatus.IDLE;

  /**
   * constructor
   * WHY: Bootstraps the server with necessary external dependencies.
   */
  constructor(context: Context, publisher: IKafkaConsumer) {
    this.context = context;
    this.publisher = publisher;

    // WHY: Hono provides a developer-friendly API similar to Express but with significantly better performance.
    this.app = new Hono();

    this.setupStandardMiddlewares();
    this.setupLoggingMiddleware();
    this.setupBaseRoutes();
  }

  /**
   * setupStandardMiddlewares
   *
   * Configures the global request processing pipeline, isolating functional logic from observability.
   *
   * WHY THE ORDER MATTERS:
   * 1. **Traceability (requestId):** Must be first so ALL subsequent logs/errors have a correlation ID.
   * 2. **Compression:** Should be early to ensure maximum payload optimization for both success and error responses.
   * 3. **Security (secureHeaders):** Must wrap the handlers to ensure defensive headers are always present.
   */
  private setupStandardMiddlewares(): void {
    // correlation-id generation for distributed tracing.
    this.app.use('*', requestId({ headerName: 'X-Request-ID' }));

    // Gzip/Brotli response compression.
    this.app.use('*', compress());

    // compliance hardening headers.
    this.app.use('*', secureHeaders());

    // URL path normalization.
    this.app.use('*', trimTrailingSlash());

    // protection against Buffer-overflow and DoS attacks via oversized payloads.
    this.app.use('*', bodyLimit({ maxSize: 1024 * 1024 }));

    // Cross-Origin resource sharing management.
    this.app.use('*', cors({ origin: config.gateway.cors.origin }));

    // Strict request timeouts to prevent resource starvation.
    this.app.use('*', timeout(config.core.environment.timeout));
  }

  /**
   * setupLoggingMiddleware
   *
   * Intercepts the request execution flow to record health metrics and payload metadata.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Bottleneck Prevention:** Ensures that JSON payloads are only parsed if the logger level explicitly requires it (debug), saving thousands of CPU cycles in production.
   * 2. **Audit Trails:** Provides detailed execution time and IP logging for every incoming REST request.
   */
  private setupLoggingMiddleware(): void {
    this.app.use('*', async (c: RequestContext, next) => {
      // WHY: Optimize performance by skipping health-check chatter.
      if (c.req.path === '/favicon.ico' || c.req.path === '/healthz') {
        return await next();
      }

      // Defense-in-depth: Only execute costly payload parsing if the logger will actually process it.
      if (this.context.logger.isLevelEnabled && this.context.logger.isLevelEnabled('debug')) {
        try {
          let body = {};
          if (c.req.header('content-type')?.includes('application/json')) {
            body = await c.req.json().catch(() => ({}));
          }
          this.context.logger.debug(
            {
              headers: maskData(c.req.header()),
              body: maskData(body),
            },
            'Incoming REST Request Payload',
          );
        } catch {
          // Safe-guard against non-JSON or malformed payloads during debug logging.
        }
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
   * setupBaseRoutes
   * WHY: Registers infrastructure endpoints that don't belong to a specific business domain.
   */
  private setupBaseRoutes(): void {
    this.app.get('/healthz', (c: RequestContext) => getHealthStatus(c));
  }

  /**
   * discoverRouteFiles
   *
   * Utilizes glob pattern matching to find all dynamic routes for the current gateway.
   * WHY: Encapsulating the discovery logic makes it easier to mock during tests and clearly separates file system IO.
   */
  private async discoverRouteFiles(): Promise<Array<string>> {
    return await glob(`${process.cwd()}/gateways/${config.gateway.name}/routes/*.ts`);
  }

  /**
   * registerKafkaSchemas
   *
   * Performs a batch registration of all gathered Avro schemas to the Confluent Schema Registry.
   * WHY: A single batch operation severely reduces startup latency compared to sequential loop registration.
   */
  private async registerKafkaSchemas(schemas: Set<string>): Promise<void> {
    const uniqueSchemas = Array.from(schemas);
    if (uniqueSchemas.length > 0) {
      this.context.logger.info({ schemas: uniqueSchemas }, 'Batch registering Kafka schemas for REST routes');
      await this.publisher.registerSchemas(uniqueSchemas);
    }
  }

  /**
   * mountRoute
   *
   * Programmatically instantiates and binds an individual route file to the Hono instance.
   *
   * HOW IT WORKS:
   * 1. Dynamically imports the route.
   * 2. Adds its schemas to the global registration pool.
   * 3. Wraps domain-specific middlewares.
   * 4. Binds the final controller handler.
   */
  private async mountRoute(routePath: string, allRequiredSchemas: Set<string>): Promise<void> {
    const Route = await import(routePath);
    const route = new Route.default(this.context);

    // Collect schemas for batch registration.
    route.useSchemas?.forEach((s: string) => allRequiredSchemas.add(s));

    const factory = createFactory();
    const middlewares: Array<ReturnType<typeof factory.createMiddleware>> = [];

    // HOW: Map domain-specific middlewares into the Hono execution context.
    for (const middlewarePath of route.useMiddlewares || []) {
      const Middleware = await import(middlewarePath);
      middlewares.push(
        factory.createMiddleware(async (c, next) => {
          return await Middleware.default(this.context, c, next);
        }),
      );
    }

    // Final handler assembly: Middleware Chain -> Controller logic.
    const handlers = factory.createHandlers(...(middlewares as [any]), async (c: RequestContext) => {
      return await route.handler(this.context, c);
    });

    this.app.on(route.method, route.path, ...handlers);
    this.context.logger.info(`Route registered: [${route.method}] ${route.path}`);
  }

  /**
   * registerRoutes
   *
   * Dynamically bootstaps the REST routing table by discovering route definitions in the gateways folder.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Extensibility:** New routes can be added by simply creating a file, with no need to modify the core server logic.
   * 2. **Performance (Schema Priming):** Registering schemas at startup ensures that the first API call to a webhook doesn't suffer from Registry RTT.
   */
  public async registerRoutes(): Promise<void> {
    this.context.logger.info({ gateway: config.gateway.name }, 'Registering dynamic REST routes for gateway...');
    const routes = await this.discoverRouteFiles();
    const allRequiredSchemas = new Set<string>();

    for (const routePath of routes) {
      await this.mountRoute(routePath, allRequiredSchemas);
    }

    await this.registerKafkaSchemas(allRequiredSchemas);
  }

  /**
   * configureErrorHandling
   *
   * Centralized interceptor for all synchronous and asynchronous exceptions in the REST layer.
   *
   * HOW IT WORKS:
   * 1. Categorizes error types (e.g., standard HTTPExceptions vs unknown crashes).
   * 2. For unknown crashes, reports full context (headers, methods, path) to Sentry.
   * 3. Returns a structured JSON error response to the client.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Security:** Masks internal stack traces in production to prevent information leakage.
   * 2. **Traceability:** Returns an 'error_id' to the client, which can be used to immediately locate the crash in Sentry.
   */
  public configureErrorHandling(): void {
    this.app.onError((err, c) => {
      this.context.logger.error({ err, method: c.req.method, path: c.req.path }, 'Rest Server Exception intercepted by global error handler');

      // 4xx/5xx explicit Hono exceptions are returned directly.
      if (err instanceof HTTPException) {
        return c.json(
          {
            error: err.message,
            code: 'HTTP_EXCEPTION',
          },
          err.status as any,
        );
      }

      // Unexpected failures are reported to the monitoring infra.
      const errorID = captureException(err, {
        transactionName: `REST Error: ${c.req.method} ${c.req.path}`,
        tags: {
          http_method: c.req.method,
          http_path: c.req.path,
        },
        contexts: {
          'Execution Details': {
            whatsHappening: "The REST gateway's global error handler caught an unhandled exception.",
            expectedOutcome: 'The request should have been processed successfully by the specific domain handler.',
            possibleCauses: '1. Null pointer reference. 2. Unchecked database error. 3. External API timeout.',
          },
        },
        extra: {
          headers: c.req.header(),
          query: c.req.query(),
        },
      });

      return c.json(
        {
          error: 'Internal Server Error',
          code: 'INTERNAL_SERVER_ERROR',
          error_id: errorID,
        },
        500,
      );
    });

    // WHY: Standardizing 404 responses for centralized API consistency.
    this.app.notFound((c) => c.json({ error: 'Endpoint Not Found', code: 'NOT_FOUND' }, 404));
  }

  /**
   * setupDistributedRateLimiter
   *
   * Initializes a dedicated Redis connection for the rate limiting store in production.
   * WHY: Distributed rate limiting is critical in a multi-pod cluster where local memory maps are ineffective.
   */
  private async setupDistributedRateLimiter(): Promise<void> {
    if (!config.core.environment.isProd) return;

    this.rateLimitClient = createClient({
      url: config.data.redis.rateLimit,
      socket: {
        connectTimeout: 10000,
        keepAlive: true,
        keepAliveInitialDelay: 5000,
        reconnectStrategy: (retries: number) => {
          const delay = Math.min(Math.pow(2, retries) * 50, 5000);
          const jitter = Math.random() * 0.4 + 0.8;
          return delay * jitter;
        },
      },
    });

    this.rateLimitClient.on('error', (err) => this.context.logger.error(err, 'Rate Limit Redis Error'));

    await this.rateLimitClient.connect();
    this.context.logger.info('Connected to Rate Limit Redis (REST)');

    this.app.use(
      '*',
      rateLimiter({
        windowMs: 15 * 60 * 1000,
        max: 500,
        client: this.rateLimitClient,
        logger: this.context.logger,
      }),
    );
  }

  /**
   * bindServer
   *
   * Uses the high-performance Hono Node.js adapter to attach the app to the network interface.
   * WHY: Wrapping in a Promise guarantees that we don't signal 'RUNNING' until the port is successfully acquired.
   */
  private async bindServer(host: string, port: number): Promise<ServerType> {
    return new Promise<ServerType>((resolve, reject) => {
      try {
        const server = serve({ fetch: this.app.fetch, port }, () => {
          server.removeListener('error', errorHandler);
          resolve(server);
        });
        const errorHandler = (err: Error) => {
          reject(err);
        };
        server.on('error', errorHandler);
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * start
   *
   * Triggers the server bootstrap sequence, rate limiters, and binds the port.
   */
  public async start(): Promise<ServerType> {
    if (this.status !== ServerStatus.IDLE) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring start() call as server is not in IDLE state');
      return this.server;
    }

    this.status = ServerStatus.STARTING;
    const host = config.core.network.host;
    const port = config.core.network.port;

    try {
      await this.setupDistributedRateLimiter();

      this.server = await this.bindServer(host, port);

      this.status = ServerStatus.RUNNING;
      this.context.logger.info(`REST Server ready at http://${host}:${port}`);

      return this.server;
    } catch (error) {
      this.status = ServerStatus.FAILED;
      this.context.logger.error(error, 'Failed to start REST server');
      throw error;
    }
  }

  /**
   * stop
   * WHY: Essential for zero-downtime rolling deploys. Closes connections gracefully and flushes state.
   */
  public async stop(): Promise<void> {
    if (this.status !== ServerStatus.RUNNING && this.status !== ServerStatus.STARTING) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring stop() call as server is not active');
      return;
    }

    this.status = ServerStatus.STOPPING;
    this.context.logger.info('Stopping REST server...');

    try {
      if (this.rateLimitClient) {
        await this.rateLimitClient.quit();
      }

      if (this.server) {
        await new Promise<void>((resolve, reject) => {
          this.server.close((err?: Error) => {
            if (err) {
              this.context.logger.error(err, 'Error closing HTTP server');
              return reject(err);
            }
            resolve();
          });
        });
      }

      this.status = ServerStatus.STOPPED;
      this.context.logger.info('REST server stopped successfully');
    } catch (error) {
      this.status = ServerStatus.FAILED;
      this.context.logger.error(error, 'Crash during REST server shutdown');
      throw error;
    }
  }

  public getApp(): Hono {
    return this.app;
  }
}

/**
 * createRestServer
 *
 * MISSION-CRITICAL Factory function for REST orchestration.
 *
 * HOW IT WORKS:
 * 1. Loads system-wide dependencies (Config, Logger).
 * 2. Establishes core infrastructure connections (Database, Redis, Kafka).
 * 3. Instantiates the RestServer and pre-registers dynamic routes.
 * 4. Configures OS and Process handlers for graceful shutdown (SIGINT/SIGTERM/Health check hooks).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Coordinated Startup:** Ensures that the publisher and database are online before the server begins listening for requests.
 * 2. **Resilience:** Centralizes the cleanup logic to guarantee that database and messaging connections are never left orphaned.
 */
export const createRestServer = async (context: Context): Promise<RestServer> => {
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Infrastructure initialization.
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
   * gracefulShutdown
   * HOW: coordinated termination of the server and all its infrastructure clients.
   */
  const gracefulShutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    context.logger.info(`Received ${signal}. Draining REST gateway...`);

    // Safety Timeout: Prevent the process from hanging if connections fail to close.
    const forceExit = setTimeout(() => {
      context.logger.error('Graceful shutdown stalled; forcing hard exit.');
      process.exit(1);
    }, 10000);

    try {
      await restServer.stop();
      await publisher.disconnectPublisher();
      await memoryDatabase.disconnect();
      await context.database?.disconnect();
      await deps.close();
      await flushErrors();

      clearTimeout(forceExit);
      context.logger.info('REST gateway shutdown sequence complete.');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Catastrophic error during REST gateway shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return restServer;
};
