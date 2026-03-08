/**
 * @file GraphqlServer.ts
 * @description Mission-critical Apollo Server implementation for the Amaterasu ecosystem.
 *
 * This server is designed for high-scale production environments, featuring distributed rate limiting,
 * advanced security hardening, and robust observability. It serves as the primary gateway for all
 * unified GraphQL operations.
 */

// Application imports
import config from '@config/configuration'; // Global configuration for environment, network, and security settings.
import { createMemoryDatabase } from '@framework/dependencies/memory'; // Factory to initialize Redis/Dragonfly instances for state management.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Security: Prevents PII and sensitive credentials from leaking into debug logs.
import { Context } from '@framework/interfaces/context'; // Type definition for the dependency injection container context.
import { ICurrentUser } from '@framework/interfaces/current-user'; // Interface representing the authenticated user in the request lifecycle.
import { IMutationResolver, IQueryResolver, IResolver, IResolverContext, ISubscriptionResolver } from '@framework/interfaces/graphql'; // Core GraphQL resolver contracts to ensure strict type compliance across the gateway.

// Module imports
import { ApolloServer } from '@apollo/server'; // The primary GraphQL server engine for Node.js.
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer'; // Plugin to ensure clean HTTP server shutdown.
import { GraphQLSchema } from 'graphql'; // Core GraphQL types for building and extending schema definitions.

import { ApolloServerPluginInlineTrace } from '@apollo/server/plugin/inlineTrace'; // Enables performance tracing for Apollo Studio/local debugging.
import { expressMiddleware } from '@as-integrations/express5'; // Integration layer between Apollo and Express 5.
import { captureException, flushErrors, setupRequestHandler } from '@framework/dependencies/error-reporter'; // Global error tracking and reporting via Sentry.
import { createPubSub } from '@framework/dependencies/pubsub'; // Factory for Redis-backed pub/sub for distributed subscriptions.
import { authDirectiveTransformer, roleDirectiveTransformer } from '@framework/graphql/directives'; // Custom SDL directives for declarative security.
import { getHealthStatus } from '@framework/graphql/health-check'; // Handler for Kubernetes/LB liveness and readiness probes.
import { getAuthKeys } from '@framework/helpers/auth-keys'; // Handler to expose public JWKS for third-party token verification.
import { verifyJWS } from '@framework/helpers/jws'; // Cryptographic helper to validate incoming user tokens.
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error'; // Helper to standardize and sanitize GraphQL error responses.
import { createPublisher } from '@framework/kafka/consumer'; // Kafka integration for streaming domain events.
import { makeExecutableSchema } from '@graphql-tools/schema'; // Utility to combine type definitions and resolvers into a executable schema.
import { Role } from '@prisma/client'; // User role enumeration generated from the database schema.
import { createDependencies } from '@shared/dependencies'; // Factory to load shared cross-cutting system dependencies.
import { createDataLoaders } from '@shared/helpers/dataloaders'; // Factory to instantiate request-scoped DataLoaders to solve N+1 problems.
import compression from 'compression'; // Middleware to compress HTTP responses for better performance.
import cors from 'cors'; // Cross-Origin Resource Sharing middleware for safe browser access.
import express from 'express'; // Fast, unopinionated, minimalist web framework for Node.js.
import rateLimit from 'express-rate-limit'; // Middleware for standardizing request quotas.
import requestID from 'express-request-id'; // Injects a unique UUID into every request for distributed tracing.
import fs from 'fs'; // Node.js file system module for reading schema files.
import { glob } from 'glob'; // Utility for pattern-matching file paths during resolver auto-loading.
import depthLimit from 'graphql-depth-limit'; // Defensive tool to prevent DoS via overly complex GraphQL queries.
import { withFilter } from 'graphql-subscriptions'; // Helper to apply conditional logic to subscription events.
import { useServer } from 'graphql-ws/use/ws'; // Modern GraphQL WebSocket library for real-time subscriptions.
import helmet from 'helmet'; // Hardens the Express app by setting various security-focused HTTP headers.
import http from 'http'; // Standard Node.js HTTP server module.
import path from 'path'; // Utility for resolving and joining file system paths.
import { RedisStore } from 'rate-limit-redis'; // Redis storage adaptor for 'express-rate-limit' to support distributed nodes.
import { createClient, RedisClientType } from 'redis'; // Native Redis client for high-performance key-value operations.
import { WebSocketServer } from 'ws'; // Node.js WebSocket library for low-level socket management.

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
 * GraphqlServer Class
 *
 * Encapsulates the integration between Express, Apollo Server, and the Amaterasu framework.
 *
 * HOW IT WORKS:
 * 1. Constructor: Sets up basic HTTP server and security hardening (Helmet, Trust Proxy).
 * 2. start(): Orchestrates the initialization of the GraphQL engine with explicit status guards.
 * 3. stop(): Implements a rigorous graceful shutdown sequence with explicit status guards.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Scalability:** Designed for horizontal scaling using Redis for both Pub/Sub and Rate Limiting.
 * 2. **Security-First:** Implements strict depth limiting, CSRF prevention, and masked error responses by default.
 * 3. **Observability:** Integrated with Sentry, Pino logging, and per-request UUIDs for deep operational insights.
 * 4. **Reliability:** Uses a finite state machine (ServerStatus) to ensure deterministic lifecycle transitions.
 */
export class GraphqlServer {
  public readonly app: express.Application; // The underlying Express 5 application instance.
  public readonly httpServer: http.Server; // The Node.js HTTP server mounting the app.
  public readonly context: Context; // The framework-level context container.
  public apolloServer!: ApolloServer<IResolverContext>; // The running Apollo Server instance.
  private rateLimitClient?: RedisClientType; // Dedicated Redis client specifically for distributed rate limiting.
  private status: ServerStatus = ServerStatus.IDLE; // Current operational status of the server instance.

  /**
   * Initializes the server with basic HTTP hardening and high-load optimizations.
   *
   * HOW:
   * 1. Creates an Express 5 application and sets 'trust proxy' for accurate IP tracking.
   * 2. Wraps the app in a standard Node.js HTTP server.
   * 3. Sets specific TCP timeouts to align with ingress infrastructure.
   * 4. Mounts the Sentry request handler as the very first middleware.
   *
   * WHY:
   * 1. **Proxy Transparency:** 'trust proxy' is critical for rate limiting and logging to see the true client IP instead of the internal load balancer.
   * 2. **Connection Resilience:** 'keepAliveTimeout' and 'headersTimeout' are tuned to prevent "Connection Reset by Peer" errors when proxies try to reuse closed sockets.
   * 3. **Observability:** Early mounting of setupRequestHandler ensures we capture the maximum amount of request metadata for error reporting.
   *
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;
    this.app = express();

    // Trust the first proxy in front of us (e.g., Nginx, Haproxy).
    this.app.set('trust proxy', 1);

    // Create the raw HTTP server instance.
    this.httpServer = http.createServer(this.app);

    // WHY: 65s timeout ensures we are slightly slower than typical proxy timeouts (60s), preventing race conditions during socket reuse.
    this.httpServer.keepAliveTimeout = 65000;
    this.httpServer.headersTimeout = 66000;

    // Initialize error tracking middleare.
    setupRequestHandler(this.app);
  }

  /**
   * start
   *
   * Orchestrates the complex startup of the GraphQL engine, real-time WebSockets, and distributed state stores.
   *
   * HOW IT WORKS:
   * 1. Generates the executable schema (typeDefs + resolvers + directives).
   * 2. Boots the 'graphql-ws' server on the existing HTTP listener.
   * 3. Configures and starts the Apollo Server instance with defense-in-depth plugins.
   * 4. Conditionally connects to Redis for distributed rate limiting in production.
   * 5. Finalizes the Express middleware pipeline and starts listening for HTTP traffic.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Protocol Multiplexing:** Running HTTP and WS on the same port simplifies infrastructure (ALB/Ingress) configuration.
   * 2. **Defense-in-Depth:** Implements multiple layers of protection including depth limits, masked field suggestions, and bounded caches.
   * 3. **Manual Signal Handling:** 'stopOnTerminationSignals' is disabled because we implement a more sophisticated hierarchical drainage in 'createGraphQLServer'.
   */
  public async start(): Promise<void> {
    // Guard: Prevent double-start or illegal transitions.
    // WHY: Calling listen() on an already-listening server throws ERR_SERVER_ALREADY_LISTEN.
    if (this.status !== ServerStatus.IDLE) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring start() call as server is not in IDLE state');
      return;
    }

    this.status = ServerStatus.STARTING;

    try {
      // Compile and validate the dynamic GraphQL schema.
      const schema = await this.createSchema();

      /**
       * WebSocket Server Configuration
       * WHY: We use 'ws' and 'graphql-ws' together as it is the modern, performant standard for subscriptions.
       */
      const wsServer = new WebSocketServer({
        server: this.httpServer,
        path: '/graphql', // WHY: Shared path with HTTP ensures simple URL management for clients.
      });

      /**
       * Subscriptions Lifecycle Management
       * WHY: Provides a hook into the WebSocket server to handle context creation and cleanup.
       */
      const serverCleanup = useServer(
        {
          schema,
          context: this.getSubscriptionContext(), // WHY: Subscriptions need a specialized context for token validation.
          onConnect: async () => {
            this.context.logger.info('WebSocket connection established');
          },
          onDisconnect: async () => {
            // WebSocket connection disconnected
          },
          onClose: async () => {
            // WebSocket server closed
          },
          onError: async (_ctx, message, errors) => {
            this.context.logger.error({ message, errors }, 'WebSocket subscription error');
          },
        },
        wsServer,
      );

      /**
       * @plugin RequestLoggerPlugin
       * Implementation of an Apollo plugin to log every incoming operation.
       * WHY: Essential for audit trails and debugging performance issues in production.
       */
      const RequestLoggerPlugin = {
        requestDidStart: async (requestContext: any) => {
          // Guard: Skip logging introspection to avoid flooding logs with developer-tool traffic.
          if (requestContext.request.operationName !== 'IntrospectionQuery') {
            const maskedVariables = maskData(requestContext.request.variables);
            this.context.logger.debug(
              {
                query: requestContext.request.query,
                variables: maskedVariables,
              },
              'GraphQL request started',
            );
          }
        },
      };

      /**
       * Apollo Server Initialization
       *
       * HOW: Configures the core engine with production-hardened defaults.
       */
      this.apolloServer = new ApolloServer<IResolverContext>({
        schema,
        // WHY: Introspection is a security risk in production as it exposes the entire schema to potential attackers.
        introspection: !config.core.environment.isProd,
        csrfPrevention: true, // WHY: Prevents browser-based side-channel attacks by requiring specific headers.
        cache: 'bounded', // WHY: Prevents memory exhaustion attacks via large cache keys.
        stopOnTerminationSignals: false, // WHY: We handle SIGTERM manually for precise drainage order.
        validationRules: [depthLimit(10)], // WHY: DoS protection against recursive query attacks.
        includeStacktraceInErrorResponses: !config.core.environment.isProd, // WHY: Security: Stack traces reveal internal folder structures and logic.
        /**
         * formatError
         * Centralized error sanitizer and Sentry reporter.
         */
        formatError: (formattedError, error) => {
          this.context.logger.error(error, 'GraphQL Execution Error');

          // Allow explicitly safe errors to bypass generic masking.
          if (formattedError.extensions?.public) {
            return formattedError;
          }

          // Capture the exception in Sentry with rich metadata.
          const errorID = captureException(error, {
            transactionName: 'GraphQL Request',
            tags: {
              graphql_error_code: (formattedError.extensions?.code as string) || 'UNKNOWN',
            },
            contexts: {
              'Execution Details': {
                whatsHappening: 'The Apollo Server formatError lifecycle callback caught an error while executing resolver chains.',
                expectedOutcome: 'The GraphQL query or mutation should have accurately resolved and returned a fully typed response.',
                possibleCauses: '1. Resolver unhandled exception. 2. Invalid structure. 3. Infrastructure timeout. 4. Context failure.',
              },
            },
            extra: {
              graphqlQuery: formattedError.path,
              graphqlLocations: formattedError.locations,
              originalError: error,
            },
          });

          /**
           * Generic Error Response
           * WHY: Opaque error messages block information disclosure attacks.
           */
          return {
            message: 'Internal Server Error',
            extensions: {
              code: 'INTERNAL_SERVER_ERROR',
              errorId: errorID, // WHY: Provides a correlation ID for the user to report and us to find in Sentry.
            },
          };
        },
        plugins: [
          RequestLoggerPlugin,
          ApolloServerPluginDrainHttpServer({ httpServer: this.httpServer }),
          {
            // Custom plugin logic to handle WS disposal during Apollo shutdown.
            async serverWillStart() {
              return {
                async drainServer() {
                  await serverCleanup.dispose();
                },
              };
            },
          },
          /**
           * Security Plugin: Field Suggestions Masker
           * Prevents schema mining by obscuring suggestions.
           */
          ...(config.core.environment.isProd
            ? [
                {
                  async requestDidStart() {
                    return {
                      async didEncounterErrors(requestContext: any) {
                        if (requestContext.errors) {
                          requestContext.errors.forEach((err: any) => {
                            if (err.message.includes('Did you mean')) {
                              err.message = 'Invalid query.';
                            }
                          });
                        }
                      },
                    };
                  },
                },
              ]
            : []),
          // Inline profiling traces for performance tuning.
          ApolloServerPluginInlineTrace({
            includeErrors: { transform: (err) => (config.core.environment.isProd ? null : err) },
          }),
        ],
      });

      // Boot the Apollo engine.
      await this.apolloServer.start();

      /**
       * Distributed Rate Limiting (Redis Store)
       *
       * WHY: In a cluster, standard in-memory rate limiting is ineffective as quotas aren't shared.
       * We use a dedicated Redis instance to track IP-based and user-based quotas across all nodes.
       */
      if (config.core.environment.isProd) {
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

        this.rateLimitClient.on('error', (err) => this.context.logger.error(err, 'Rate Limit Redis Client Error'));

        this.rateLimitClient.on('ready', () => {
          this.context.logger.info('Connected to Rate Limit Redis');

          // Start manual heartbeat.
          const heartbeatInterval = setInterval(async () => {
            if (this.rateLimitClient?.isOpen) {
              try {
                await this.rateLimitClient.ping();
              } catch (error) {
                this.context.logger.error(error, 'Rate Limit Redis heartbeat failed');
              }
            } else {
              clearInterval(heartbeatInterval);
            }
          }, 30000);
        });

        await this.rateLimitClient.connect();
      }

      // Finalize the middleware pipeline.
      this.applyMiddlewares();

      const host = config.core.network.host;
      const port = config.core.network.port;

      /**
       * HTTP Listen Orchestration
       *
       * HOW: Uses a Promise-wrapped listener with an explicit error interceptor.
       * WHY: 'httpServer.listen' is asynchronous; we must wait for the 'listening' event to confirm success,
       * while also catching 'error' events (like EADDRINUSE) to prevent the process from hanging.
       */
      await new Promise<void>((resolve, reject) => {
        // Temporary error listener for the binding phase.
        const errorHandler = (err: Error) => {
          this.status = ServerStatus.FAILED;
          this.context.logger.error(err, 'Failed to start HTTP listener');
          reject(err);
        };

        this.httpServer.once('error', errorHandler);

        this.httpServer.listen(port, host, () => {
          // Success: Remove the temporary error listener and resolve.
          this.httpServer.removeListener('error', errorHandler);
          this.status = ServerStatus.RUNNING;
          resolve();
        });
      });

      this.context.logger.info(`GraphQL server ready at http://${host}:${port}`);
      this.context.logger.info(`Subscriptions ready at ws://${host}:${port}`);
    } catch (error) {
      this.status = ServerStatus.FAILED;
      this.context.logger.error(error, 'Crash during GraphQL server startup');
      throw error;
    }
  }

  /**
   * stop
   *
   * Implements a rigorous graceful shutdown procedure to protect in-flight requests.
   *
   * HOW IT WORKS:
   * 1. Stops the Apollo Server engine first to stop accepting new GraphQL operations.
   * 2. Quits the distributed rate-limit Redis client.
   * 3. Closes the raw HTTP server, allowing pending TCP connections to drain.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Data Integrity:** Ensuring all pending resolvers finish their execution preventing partial state writes.
   * 2. **Professional Drainage:** Using 'quit()' on Redis ensures any buffered commands are flushed before the client disconnects.
   */
  public async stop(): Promise<void> {
    // Guard: Only allow stopping if the server is currently active.
    if (this.status !== ServerStatus.RUNNING && this.status !== ServerStatus.STARTING) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring stop() call as server is not active');
      return;
    }

    this.status = ServerStatus.STOPPING;
    this.context.logger.info('Stopping GraphQL server...');

    try {
      // Shutdown the Apollo engine.
      if (this.apolloServer) {
        await this.apolloServer.stop();
      }

      // Close state store connections.
      if (this.rateLimitClient) {
        await this.rateLimitClient.quit();
      }

      // Close the HTTP listener.
      await new Promise<void>((resolve, reject) => {
        this.httpServer.close((err) => {
          if (err) return reject(err);
          resolve();
        });
      });

      this.status = ServerStatus.STOPPED;
      this.context.logger.info('GraphQL server stopped successfully');
    } catch (error) {
      this.status = ServerStatus.FAILED;
      this.context.logger.error(error, 'Error during GraphQL server stop');
      throw error;
    }
  }

  /**
   * applyMiddlewares
   *
   * Configures the Express middleware pipeline in a specific order optimized for security and performance.
   *
   * HOW IT WORKS:
   * 1. Enables Gzip compression for smaller payload transfers.
   * 2. Configures CORS to restrict API access to trusted origins.
   * 3. Mounts security headers (Helmet) in production.
   * 4. Injects per-request UUIDs (requestID) for trace correlation.
   * 5. Mounts health-check and JWKS public endpoints.
   * 6. Appends the distributed Redis rate limiter.
   * 7. Finally, integrates the Apollo Server middleware at the '/graphql' path.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Compression First:** Compressing the stream early on preserves CPU cycles further down the pipe and reduces latency.
   * 2. **Security Headers:** Helmet is essential for preventing XSS, Clickjacking, and other common web vulnerabilities.
   * 3. **Distributed Rate Limiting:** Protecting the '/graphql' endpoint with Redis ensures cluster-wide protection against brute-force or DoS attacks.
   * 4. **Tracing:** Adding 'requestID' early allows us to associate all logs and Sentry errors from this request with a single unique identifier.
   */
  public applyMiddlewares(): void {
    // WHY: Significant bandwidth savings for large JSON payloads.
    this.app.use(compression());

    const corsOptions = {
      origin: config.gateway.cors.origin,
      methods: 'GET,POST,OPTIONS',
      optionsSuccessStatus: 200,
    };

    // WHY: Permisive CORS can lead to CSRF; we restrict it based on configuration.
    this.app.use(cors(corsOptions));

    // WHY: Standard security hardening for production Express apps.
    if (config.core.environment.isProd) {
      this.app.use(helmet());
    }

    this.app.use(express.json());
    this.app.use(requestID()); // WHY: Injects 'req.id' for correlation across distributed services.

    // Health check endpoint for Orchestrator (K8s/ALB)
    this.app.get('/healthz', getHealthStatus);

    // Endpoint to retrieve public JWS keys for third-party verification.
    this.app.get('/jwks', (req, res) => getAuthKeys(req, res));

    // WHY: Security hardening: Explicitly limit the size of incoming JSON payloads to prevent memory exhaustion attacks.
    this.app.use(express.json({ limit: '100kb' }));

    /**
     * Production Rate Limiter (Distributed)
     *
     * HOW: Uses a sliding-window algorithm backed by Redis.
     * WHY: Authenticated users get a 10x higher quota to ensure legitimate business traffic is prioritized over anonymous scrapers.
     */
    if (config.core.environment.isProd && this.rateLimitClient) {
      this.app.use(
        '/graphql',
        rateLimit({
          windowMs: 15 * 60 * 1000, // 15 minutes window.
          max: (req: express.Request) => {
            // WHY: Prioritize authenticated clients with higher limits.
            if (req.headers.authorization) {
              return 1000;
            }
            return 100;
          },
          standardHeaders: 'draft-7',
          legacyHeaders: false,
          store: new RedisStore({
            // HOW: Directly uses the 'rateLimitClient' for Redis commands.
            sendCommand: (...args: string[]) => this.rateLimitClient!.sendCommand(args),
          }),
          message: {
            message: 'Too many requests, please try again later.',
            code: 'TOO_MANY_REQUESTS',
          },
          handler: (req, res, _next, options) => {
            // WHY: Alerting on rate limit breaches helps identify potential attacks early.
            this.context.logger.warn({ ip: req.ip, user: req.headers.authorization ? 'authenticated' : 'anonymous' }, 'Rate limit exceeded');
            res.status(options.statusCode).send(options.message);
          },
          keyGenerator: (req) => {
            // WHY: Rate limit based on identity first, then IP as a fallback.
            return req.headers.authorization || req.ip || 'unknown';
          },
        }),
      );
    }

    /**
     * Final interaction of Apollo Server with Express.
     *
     * WHY: We mount it last to ensure all security and tracing middlewares have executed.
     */
    this.app.use(
      '/graphql',
      expressMiddleware(this.apolloServer, {
        context: this.getRequestContext(),
      }),
    );
  }

  /**
   * createSchema
   *
   * Compiles the executable GraphQL schema from flat files and dynamic transformers.
   *
   * HOW IT WORKS:
   * 1. Reads the 'schema.graphql' SDL file from the gateway directory.
   * 2. Loads all resolvers (Queries, Mutations, etc.) via 'getResolvers'.
   * 3. Combines them using 'makeExecutableSchema'.
   * 4. Injects field-level security directives (Auth/RBAC).
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **SDL-First:** Keeping the schema in a separate file makes it language-agnostic and easier to share with consumers.
   * 2. **Modular Architecture:** Directive transformers allow us to keep authorization logic separate from business logic.
   */
  public async createSchema(): Promise<GraphQLSchema> {
    // Load the raw SDL content.
    const typeDefs = await fs.promises.readFile(path.join(process.cwd(), 'gateways', config.gateway.name, 'schema.graphql'), 'utf-8');

    // Initial schema construction.
    let schema = makeExecutableSchema({
      typeDefs,
      resolvers: await this.getResolvers(),
    });

    /**
     * Directive Instrumentation
     * WHY: We programmatically wrap resolvers with our security logic.
     */
    schema = authDirectiveTransformer(schema);
    schema = roleDirectiveTransformer(schema);

    return schema;
  }

  /**
   * registerSchemas
   *
   * Registers Avro schemas for Kafka data streaming if required by resolvers.
   *
   * HOW: Delegates schema registration to the dataStreaming dependency (Kafka).
   * WHY: Ensures that any resolver using Kafka events has the necessary schemas registered in the Schema Registry before execution.
   *
   * @param schemas List of schema names to register.
   */
  public async registerSchemas(schemas: Array<string>): Promise<void> {
    await this.context.dataStreaming?.registerSchemas(schemas);
  }

  /**
   * getResolvers
   *
   * Implements a dynamic auto-loading registry for GraphQL resolvers.
   *
   * HOW IT WORKS:
   * 1. Uses 'glob' to find all '.ts' files in the gateway's queries, mutations, subscriptions, and types folders.
   * 2. Programmatically imports each file and instantiates the resolver class.
   * 3. Maps the 'resolve' methods into a standard GraphQL resolver map.
   * 4. Automatically registers any Kafka schemas used by the resolvers.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Developer Velocity:** No need to manually import every new resolver. Adding a file to the correct folder is sufficient.
   * 2. **Modularity:** Encourages single-responsibility classes for each GraphQL operation.
   * 3. **Type Safety:** Enforces the use of IQueryResolver, IMutationResolver, etc., interfaces during registration.
   */
  public async getResolvers(): Promise<Record<string, any>> {
    let resolvers: Record<string, any> = {};

    // WHY: Glob pattern matching allows us to support dynamic feature expansion without changing core server code.
    const queryPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/queries/*.ts`);
    const mutationPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/mutations/*.ts`);
    const subscriptionPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/subscriptions/*.ts`);
    const customScalarPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/scalars/*.ts`);
    const interfacePaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/interfaces/*.ts`);
    const unionPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/unions/*.ts`);
    const typePaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/types/*.ts`);

    /**
     * Inner helper to process Query resolvers.
     */
    const getQueryResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      const type = 'Query';
      obj[type] = {};

      for (const p of paths) {
        // Dynamic import logic.
        const Resolver = await import(p);
        const resolverInstance: IQueryResolver = new Resolver.default();

        // Map the method to the schema name.
        obj[type][resolverInstance.name] = resolverInstance.resolve;
      }

      // Cleanup: Remove the Type if no resolvers were successfully loaded.
      if (Object.keys(obj[type]).length === 0) {
        delete obj[type];
      }

      return obj;
    };

    /**
     * Inner helper to process Mutation resolvers.
     */
    const getMutationResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      const type = 'Mutation';
      obj[type] = {};

      for (const p of paths) {
        const Resolver = await import(p);
        const resolverInstance: IMutationResolver = new Resolver.default();

        obj[type][resolverInstance.name] = resolverInstance.resolve;
      }

      if (Object.keys(obj[type]).length === 0) {
        delete obj[type];
      }

      return obj;
    };

    /**
     * Inner helper to process Subscription resolvers.
     *
     * WHY: Subscriptions use the 'withFilter' helper to handle asynchronous event iteration.
     */
    const getSubscriptionResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      const type = 'Subscription';
      obj[type] = {};

      for (const p of paths) {
        const Resolver = await import(p);
        const resolverInstance: ISubscriptionResolver = new Resolver.default();

        const resolverParams = resolverInstance.useFilter();

        // HOW: We wrap the iterator with the user-defined filter for fine-grained subscription control.
        const resolverHandler = withFilter(resolverParams.iterator, resolverParams.filter);

        obj[type][resolverInstance.name] = { subscribe: resolverHandler };
      }

      if (Object.keys(obj[type]).length === 0) {
        delete obj[type];
      }

      return obj;
    };

    /**
     * Inner helper to process custom types, scalars, and interfaces.
     */
    const getTypeResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      for (const p of paths) {
        const Resolver = await import(p);
        const resolverInstance: IResolver = new Resolver.default();

        obj[resolverInstance.name] = resolverInstance.resolve();
      }

      return obj;
    };

    // Sequential loading of all resolver types.
    resolvers = await getTypeResolvers(customScalarPaths, resolvers);
    resolvers = await getTypeResolvers(interfacePaths, resolvers);
    resolvers = await getTypeResolvers(unionPaths, resolvers);
    resolvers = await getTypeResolvers(typePaths, resolvers);
    resolvers = await getQueryResolvers(queryPaths, resolvers);
    resolvers = await getMutationResolvers(mutationPaths, resolvers);
    resolvers = await getSubscriptionResolvers(subscriptionPaths, resolvers);

    /**
     * COLLECTIVE SCHEMA REGISTRATION
     *
     * HOW: Collects all 'useSchemas' requirements from all loaded resolvers, deduplicates them,
     * and performs a single batch registration with the Confluent Schema Registry.
     *
     * WHY: significantly reduces startup latency by minimizing RTTs to the registry and prevents
     * race conditions where multiple resolvers might try to register the same schema simultaneously.
     */
    const allRequiredSchemas = new Set<string>();

    // Extract schemas from Query resolvers.
    if (resolvers.Query) {
      for (const path of queryPaths) {
        const Resolver = (await import(path)).default;
        new Resolver().useSchemas.forEach((s: string) => allRequiredSchemas.add(s));
      }
    }

    // Extract schemas from Mutation resolvers.
    if (resolvers.Mutation) {
      for (const path of mutationPaths) {
        const Resolver = (await import(path)).default;
        new Resolver().useSchemas.forEach((s: string) => allRequiredSchemas.add(s));
      }
    }

    // Convert Set to Array and perform batch registration.
    const uniqueSchemas = Array.from(allRequiredSchemas);
    if (uniqueSchemas.length > 0) {
      this.context.logger.info({ schemas: uniqueSchemas }, 'Batch registering Kafka schemas for GraphQL resolvers');
      await this.registerSchemas(uniqueSchemas);
    }

    // Guard: A GraphQL schema without any root operations is technically valid but practically useless.
    if (!resolvers.Query && !resolvers.Mutation && !resolvers.Subscription) {
      throw new Error('At least one Query, Mutation or Subscription resolver is required.');
    }

    return resolvers;
  }

  /**
   * getRequestContext
   *
   * Generates the request-scoped context for each incoming HTTP GraphQL operation.
   *
   * HOW IT WORKS:
   * 1. Extracts the token and locale from headers.
   * 2. Performs authentication to identify the user.
   * 3. Instantiates fresh DataLoaders for the request to ensure a clean cache.
   * 4. Populates the 'currentUser' object for downstream resolvers and directives.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Request Isolation:** Returning a fresh object for every request prevents cross-request data leakage.
   * 2. **Contextual Enrichment:** Centralizing header extraction (Locale, Idempotency) ensures all resolvers have access to shared metadata.
   */
  public getRequestContext() {
    return async ({ req }: { req: express.Request & { id?: string } }): Promise<{ context: Context; idempotencyKey: string }> => {
      const context = { ...this.context };
      const token = req.headers.authorization || '';
      const locale = req.headers['accept-language'] || '';
      const idempotencyKey = (req.headers['x-idempotency-key'] as string) || '';
      const query = req.body?.query || '';
      const requestId = req.id;

      // Identify the user.
      const user = await this.authenticate(token, query);

      // Support multi-lingual responses if requested.
      if (locale) {
        context.i18n?.setLocale(locale);
      }

      // WHY: DataLoaders must be request-scoped to prevent stale data between different user requests.
      context.dataLoaders = createDataLoaders(context);
      context.requestId = requestId;

      // HOW: Map the verified user details into the standardized ICurrentUser interface.
      context.currentUser = {
        token,
        id: user?.id,
        role: user?.role,
      } as ICurrentUser;

      return { context, idempotencyKey };
    };
  }

  /**
   * getSubscriptionContext
   *
   * Generates a persistent context for stateful WebSocket connections.
   *
   * HOW: Similar to HTTP context but pulls 'connectionParams' from the WebSocket handshake.
   * WHY: Subscriptions are long-lived; the context is created once at connection time (or on parameter change).
   */
  public getSubscriptionContext() {
    return async (ctx: { connectionParams?: Record<string, unknown>; payload?: { query?: string } }): Promise<{ context: Context; idempotencyKey: string }> => {
      const context = { ...this.context };
      const token = ctx.connectionParams?.authorization as string | '';
      const locale = ctx.connectionParams?.acceptLanguage as string | '';
      const idempotencyKey = (ctx.connectionParams?.xIdempotencyKey as string) || '';
      const query = ctx.payload?.query || '';

      const user = await this.authenticate(token, query);

      // Guard: Trace anonymous WebSocket connections as they might be an indicator of misconfiguration.
      if (user === null && token === undefined) {
        this.context.logger.warn('WebSocket connection without authorization token.');
      }

      if (locale) {
        context.i18n?.setLocale(locale);
      }

      context.dataLoaders = createDataLoaders(context);

      context.currentUser = {
        token,
        id: user?.id,
        role: user?.role,
      } as ICurrentUser;

      return { context, idempotencyKey };
    };
  }

  /**
   * authenticate
   *
   * Validates JWS tokens and implements secondary stateful verification via JTI revocation.
   *
   * HOW IT WORKS:
   * 1. Skips authentication for Introspection queries (optional security policy).
   * 2. Performs cryptographic signature verification using ES512 keys.
   * 3. Checks the 'jti' (JWT ID) against a Redis-based blacklist.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Hybrid Security:** Combines stateless (cryptography) and stateful (revocation) auth for maximum safety.
   * 2. **Logout Support:** JWS tokens are inherently non-revocable until expiry; the JTI blacklist enables immediate logout functionality.
   * 3. **Observability:** Warns on revoked tokens to help monitor for potential session hijacking attempts.
   *
   * @param token - The raw Authorization header string.
   * @param query - The incoming GraphQL operation string.
   * @returns A decoded user object or null if anonymous/invalid.
   */
  public async authenticate(token: string, query?: string): Promise<Partial<ICurrentUser> | null> {
    // WHY: Introspection is often needed by IDE tools without full auth in dev environments.
    if (query?.includes('IntrospectionQuery')) {
      return null;
    }

    // Attempt cryptographic verification.
    const verified = await verifyJWS(token);

    if (verified) {
      /**
       * JTI Revocation Check
       * WHY: This is critical for preventing the use of tokens after a user has logged out or their session was terminated.
       */
      if (verified.payload.jti) {
        // HOW: Perform a fast O(1) existence check in the Redis 'tokens' database.
        const exists = await this.context.memoryDatabase?.exists(verified.payload.jti);

        if (exists) {
          this.context.logger.warn({ jti: verified.payload.jti }, 'Token JTI was revoked via logout store');

          throwGraphQLError({
            message: 'Invalid or expired session',
            code: 'UNAUTHENTICATED',
            type: 'INVALID_TOKEN_ERROR',
            displayable: true,
          });
        }
      }

      // Map verified payload to internal User structure.
      return {
        id: verified.payload.sub as string,
        role: verified.payload.role as Role,
        token,
      };
    }

    return null;
  }
}

/**
 * createGraphQLServer
 *
 * High-level orchestration factory to bootstrap the entire GraphQL infrastructure.
 *
 * HOW IT WORKS:
 * 1. Loads all framework dependencies (DB, Kafka, PubSub).
 * 2. Establishes infrastructure connections.
 * 3. Initializes the 'GraphqlServer' instance.
 * 4. Registers OS signal handlers for SIGINT/SIGTERM.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Inversion of Control:** Decentralizing the server creation makes it easier to mock for integration tests.
 * 2. **Resilience:** Implements a sophisticated 'gracefulShutdown' that ensures all buffers are flushed before the process exits.
 * 3. **Lifecycle Management:** Centralizes the initialization of shared singletons like memoryDatabase and pubSub.
 *
 * @param context - The initial system context.
 * @returns An initialized and listening GraphqlServer instance.
 */
export const createGraphQLServer = async (context: Context): Promise<GraphqlServer> => {
  // Load shared system dependencies using the context-based DI pattern.
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('Gateway dependencies loaded successfully');

  // Establish persistent connections.
  await context.database?.connect();

  // WHY: We use a dedicated Redis database (tokens db) for session/JTI storage to avoid key collisions.
  const memoryDatabase = createMemoryDatabase(context, config.data.redis.tokens);
  await memoryDatabase.connect();

  // Initialize GraphQL-specific dependencies.
  const pubSub = createPubSub(context);
  const publisher = await createPublisher(context);
  await publisher.connectPublisher();

  // Merge infrastructure clients into the context for resolver access.
  context = { ...context, dataStreaming: publisher, pubSub, memoryDatabase };

  // Create the server instance.
  const server = new GraphqlServer(context);

  // WHY: createGraphQLServer is a factory; it should return the server instance.
  // The actual 'start()' (bind to port) is orchestrated by the main entrypoint (index.ts)
  // to allow for more precise control over the startup sequence.
  // BEFORE: await server.start(); // This was causing ERR_SERVER_ALREADY_LISTEN when index.ts called it again.

  /**
   * Graceful Shutdown Implementation
   *
   * WHY: Critical for Kubernetes zero-downtime rolling updates.
   * If we don't drain properly, K8s will forcibly kill the process, potentially cutting off resolvers mid-write.
   */
  let isShuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    // Prevent re-entry if multiple signals are received simultaneously.
    if (isShuttingDown) return;
    isShuttingDown = true;

    context.logger.info(`Received ${signal}. Starting coordinated shutdown...`);

    // Guard: Hard exit if the cleanup hangs for more than 10 seconds.
    const forceExit = setTimeout(() => {
      context.logger.error('Shutdown exceeded timeout; forcing process.exit(1)');
      process.exit(1);
    }, 10000);

    try {
      // 1. Stop accepting operations and drain HTTP.
      await server.stop();

      // 2. Safely disconnect from the Message Bus (Kafka).
      if (context.dataStreaming) {
        await (context.dataStreaming as any).disconnectPublisher();
      }

      // 3. Close State Store connections (Redis/Prisma).
      await memoryDatabase.disconnect();
      await context.database?.disconnect();

      // 4. Final framework cleanup and error buffer flush.
      await deps.close();
      await flushErrors();

      // Cleanup watchdog.
      clearTimeout(forceExit);
      context.logger.info('GraphQL Gateway shutdown successfully completed.');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Crash during graceful shutdown');
      process.exit(1);
    }
  };

  // Register listeners for OS termination signals.
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return server;
};
