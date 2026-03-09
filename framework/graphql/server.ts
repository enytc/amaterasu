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
import { createI18n } from '@framework/dependencies/i18n'; // Factory for isolating translation instances per request.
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
 */
export enum ServerStatus {
  IDLE,
  STARTING,
  RUNNING,
  STOPPING,
  STOPPED,
  FAILED,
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
  public readonly app: express.Application;
  public readonly httpServer: http.Server;
  public readonly context: Context;
  public apolloServer!: ApolloServer<IResolverContext>;
  private rateLimitClient?: RedisClientType;
  private rateLimitHeartbeat?: NodeJS.Timeout;
  private wsServer?: WebSocketServer;
  private status: ServerStatus = ServerStatus.IDLE;

  /**
   * Initializes the server with basic HTTP hardening and high-load optimizations.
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
   * initializeWebSocketServer
   *
   * Sets up the WebSocket listener for GraphQL subscriptions.
   * WHY: Extracted to decouple websocket instantiation from core GraphQL initialization.
   */
  private initializeWebSocketServer(schema: GraphQLSchema) {
    this.wsServer = new WebSocketServer({
      server: this.httpServer,
      path: '/graphql',
    });

    return useServer(
      {
        schema,
        context: this.getSubscriptionContext(),
        onConnect: async (ctx) => {
          this.context.logger.info({ connectionParams: maskData(ctx.connectionParams) }, 'WebSocket connection established');
        },
        onDisconnect: async () => {
          this.context.logger.info('WebSocket connection cleanly disconnected');
        },
        onError: async (_ctx, message, errors) => {
          this.context.logger.error({ message, errors: maskData(errors) }, 'WebSocket subscription encountered a protocol error');
        },
      },
      this.wsServer,
    );
  }

  /**
   * getRequestLoggerPlugin
   *
   * Provides a standardized Apollo Plugin for tracing incoming requests.
   */
  private getRequestLoggerPlugin() {
    return {
      requestDidStart: async (requestContext: any) => {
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
  }

  /**
   * getErrorFormatter
   *
   * Centralizes the capture and sanitization of GraphQL execution exceptions.
   */
  private getErrorFormatter() {
    return (formattedError: any, error: any) => {
      this.context.logger.error(error, 'GraphQL Execution Error');

      if (formattedError.extensions?.public) {
        return formattedError;
      }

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

      return {
        message: 'Internal Server Error',
        extensions: {
          code: 'INTERNAL_SERVER_ERROR',
          errorId: errorID,
        },
      };
    };
  }

  /**
   * initializeApolloServer
   *
   * Orchestrates Apollo Server creation, injecting schema, plugins, and formatters.
   */
  private async initializeApolloServer(schema: GraphQLSchema, serverCleanup: any): Promise<void> {
    this.apolloServer = new ApolloServer<IResolverContext>({
      schema,
      introspection: !config.core.environment.isProd,
      csrfPrevention: true,
      cache: 'bounded',
      stopOnTerminationSignals: false,
      validationRules: [depthLimit(10)],
      includeStacktraceInErrorResponses: !config.core.environment.isProd,
      formatError: this.getErrorFormatter(),
      plugins: [
        this.getRequestLoggerPlugin(),
        ApolloServerPluginDrainHttpServer({ httpServer: this.httpServer }),
        {
          async serverWillStart() {
            return {
              async drainServer() {
                await serverCleanup.dispose();
              },
            };
          },
        },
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
        ApolloServerPluginInlineTrace({
          includeErrors: { transform: (err) => (config.core.environment.isProd ? null : err) },
        }),
      ],
    });

    await this.apolloServer.start();
  }

  /**
   * setupDistributedRateLimiter
   *
   * Establishes a Redis client and configures distributed sliding-window tracking.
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

    this.rateLimitClient.on('error', (err) => this.context.logger.error(err, 'Rate Limit Redis Client Error'));

    this.rateLimitClient.on('ready', () => {
      this.context.logger.info('Connected to Rate Limit Redis');
      this.rateLimitHeartbeat = setInterval(async () => {
        if (this.rateLimitClient?.isOpen) {
          try {
            await this.rateLimitClient.ping();
          } catch (error) {
            this.context.logger.error(error, 'Rate Limit Redis heartbeat failed');
          }
        }
      }, 30000);
    });

    await this.rateLimitClient.connect();
  }

  /**
   * bindServer
   *
   * Commits the HTTP server to listen on the configured network interface.
   */
  private async bindServer(host: string, port: number): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const errorHandler = (err: Error) => {
        this.status = ServerStatus.FAILED;
        this.context.logger.error(err, 'Failed to start HTTP listener');
        reject(err);
      };

      this.httpServer.once('error', errorHandler);

      this.httpServer.listen(port, host, () => {
        this.httpServer.removeListener('error', errorHandler);
        resolve();
      });
    });
  }

  /**
   * start
   *
   * Triggers the comprehensive startup procedure.
   */
  public async start(): Promise<void> {
    if (this.status !== ServerStatus.IDLE) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring start() call as server is not in IDLE state');
      return;
    }

    this.status = ServerStatus.STARTING;

    try {
      const schema = await this.createSchema();
      const serverCleanup = this.initializeWebSocketServer(schema);
      await this.initializeApolloServer(schema, serverCleanup);
      await this.setupDistributedRateLimiter();

      this.applyMiddlewares();

      const host = config.core.network.host;
      const port = config.core.network.port;

      await this.bindServer(host, port);

      this.status = ServerStatus.RUNNING;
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
   */
  public async stop(): Promise<void> {
    if (this.status !== ServerStatus.RUNNING && this.status !== ServerStatus.STARTING) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring stop() call as server is not active');
      return;
    }

    this.status = ServerStatus.STOPPING;
    this.context.logger.info('Stopping GraphQL server...');

    try {
      if (this.apolloServer) {
        await this.apolloServer.stop();
      }

      if (this.wsServer) {
        this.wsServer.close();
      }

      if (this.rateLimitHeartbeat) {
        clearInterval(this.rateLimitHeartbeat);
      }
      if (this.rateLimitClient) {
        await this.rateLimitClient.quit();
      }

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
   */
  public applyMiddlewares(): void {
    this.app.use(compression());

    const corsOptions = {
      origin: config.gateway.cors.origin,
      methods: 'GET,POST,OPTIONS',
      optionsSuccessStatus: 200,
    };
    this.app.use(cors(corsOptions));

    if (config.core.environment.isProd) {
      this.app.use(helmet());
    }

    this.app.use(express.json({ limit: '100kb' }));
    this.app.use(requestID());

    this.app.get('/healthz', getHealthStatus);
    this.app.get('/jwks', (req, res) => getAuthKeys(req, res));

    if (config.core.environment.isProd && this.rateLimitClient) {
      this.app.use(
        '/graphql',
        rateLimit({
          windowMs: 15 * 60 * 1000,
          max: (req: express.Request) => {
            return req.headers.authorization ? 1000 : 100;
          },
          standardHeaders: 'draft-7',
          legacyHeaders: false,
          store: new RedisStore({
            sendCommand: (...args: string[]) => this.rateLimitClient!.sendCommand(args),
          }),
          message: {
            message: 'Too many requests, please try again later.',
            code: 'TOO_MANY_REQUESTS',
          },
          handler: (req, res, _next, options) => {
            this.context.logger.warn({ ip: req.ip, user: req.headers.authorization ? 'authenticated' : 'anonymous' }, 'Rate limit exceeded');
            res.status(options.statusCode).send(options.message);
          },
          keyGenerator: (req) => {
            return req.headers.authorization || req.ip || 'unknown';
          },
        }),
      );
    }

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
   */
  public async createSchema(): Promise<GraphQLSchema> {
    const typeDefs = await fs.promises.readFile(path.join(process.cwd(), 'gateways', config.gateway.name, 'schema.graphql'), 'utf-8');

    let schema = makeExecutableSchema({
      typeDefs,
      resolvers: await this.getResolvers(),
    });

    schema = authDirectiveTransformer(schema);
    schema = roleDirectiveTransformer(schema);

    return schema;
  }

  public async registerSchemas(schemas: Array<string>): Promise<void> {
    await this.context.dataStreaming?.registerSchemas(schemas);
  }

  private async loadQueryResolvers(paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> {
    const type = 'Query';
    obj[type] = {};
    for (const p of paths) {
      const Resolver = await import(p);
      const resolverInstance: IQueryResolver = new Resolver.default();
      obj[type][resolverInstance.name] = resolverInstance.resolve;
    }
    if (Object.keys(obj[type]).length === 0) delete obj[type];
    return obj;
  }

  private async loadMutationResolvers(paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> {
    const type = 'Mutation';
    obj[type] = {};
    for (const p of paths) {
      const Resolver = await import(p);
      const resolverInstance: IMutationResolver = new Resolver.default();
      obj[type][resolverInstance.name] = resolverInstance.resolve;
    }
    if (Object.keys(obj[type]).length === 0) delete obj[type];
    return obj;
  }

  private async loadSubscriptionResolvers(paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> {
    const type = 'Subscription';
    obj[type] = {};
    for (const p of paths) {
      const Resolver = await import(p);
      const resolverInstance: ISubscriptionResolver = new Resolver.default();
      const resolverParams = resolverInstance.useFilter();
      const resolverHandler = withFilter(resolverParams.iterator, resolverParams.filter);
      obj[type][resolverInstance.name] = { subscribe: resolverHandler };
    }
    if (Object.keys(obj[type]).length === 0) delete obj[type];
    return obj;
  }

  private async loadTypeResolvers(paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> {
    for (const p of paths) {
      const Resolver = await import(p);
      const resolverInstance: IResolver = new Resolver.default();
      obj[resolverInstance.name] = resolverInstance.resolve();
    }
    return obj;
  }

  private extractSchemasFromResolvers(paths: Array<string>, requiredSchemas: Set<string>): void {
    for (const p of paths) {
      const Resolver = require(p).default;
      new Resolver().useSchemas?.forEach((s: string) => requiredSchemas.add(s));
    }
  }

  /**
   * getResolvers
   *
   * Implements a dynamic auto-loading registry for GraphQL resolvers.
   */
  public async getResolvers(): Promise<Record<string, any>> {
    let resolvers: Record<string, any> = {};

    const queryPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/queries/*.ts`);
    const mutationPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/mutations/*.ts`);
    const subscriptionPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/subscriptions/*.ts`);
    const customScalarPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/scalars/*.ts`);
    const interfacePaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/interfaces/*.ts`);
    const unionPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/unions/*.ts`);
    const typePaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/types/*.ts`);

    resolvers = await this.loadTypeResolvers(customScalarPaths, resolvers);
    resolvers = await this.loadTypeResolvers(interfacePaths, resolvers);
    resolvers = await this.loadTypeResolvers(unionPaths, resolvers);
    resolvers = await this.loadTypeResolvers(typePaths, resolvers);
    resolvers = await this.loadQueryResolvers(queryPaths, resolvers);
    resolvers = await this.loadMutationResolvers(mutationPaths, resolvers);
    resolvers = await this.loadSubscriptionResolvers(subscriptionPaths, resolvers);

    const allRequiredSchemas = new Set<string>();

    if (resolvers.Query) this.extractSchemasFromResolvers(queryPaths, allRequiredSchemas);
    if (resolvers.Mutation) this.extractSchemasFromResolvers(mutationPaths, allRequiredSchemas);

    const uniqueSchemas = Array.from(allRequiredSchemas);
    if (uniqueSchemas.length > 0) {
      this.context.logger.info({ schemas: uniqueSchemas }, 'Batch registering Kafka schemas for GraphQL resolvers');
      await this.registerSchemas(uniqueSchemas);
    }

    if (!resolvers.Query && !resolvers.Mutation && !resolvers.Subscription) {
      throw new Error('At least one Query, Mutation or Subscription resolver is required.');
    }

    return resolvers;
  }

  public getRequestContext() {
    return async ({ req }: { req: express.Request & { id?: string } }): Promise<{ context: Context; idempotencyKey: string }> => {
      const context = { ...this.context };
      const token = req.headers.authorization || '';
      const locale = req.headers['accept-language'] || '';
      const idempotencyKey = (req.headers['x-idempotency-key'] as string) || '';
      const query = req.body?.query || '';
      const requestId = req.id;

      const user = await this.authenticate(token, query);

      if (locale) {
        context.i18n = createI18n(context);
        context.i18n.setLocale(locale);
      }

      context.dataLoaders = createDataLoaders(context);
      context.requestId = requestId;

      context.currentUser = {
        token,
        id: user?.id,
        role: user?.role,
      } as ICurrentUser;

      return { context, idempotencyKey };
    };
  }

  public getSubscriptionContext() {
    return async (ctx: { connectionParams?: Record<string, unknown>; payload?: { query?: string } }): Promise<{ context: Context; idempotencyKey: string }> => {
      const context = { ...this.context };
      const token = ((ctx.connectionParams?.authorization || ctx.connectionParams?.Authorization) as string) || '';
      const locale = ctx.connectionParams?.acceptLanguage as string | '';
      const idempotencyKey = (ctx.connectionParams?.xIdempotencyKey as string) || '';
      const query = ctx.payload?.query || '';

      const user = await this.authenticate(token, query);

      if (user === null && token === undefined) {
        this.context.logger.warn('WebSocket connection without authorization token.');
      }

      if (locale) {
        context.i18n = createI18n(context);
        context.i18n.setLocale(locale);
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

  public async authenticate(token: string, query?: string): Promise<Partial<ICurrentUser> | null> {
    if (query?.includes('IntrospectionQuery')) {
      return null;
    }

    const verified = await verifyJWS(token);

    if (verified) {
      if (verified.payload.jti) {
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
 * initializeMemoryDatabase
 *
 * Factory helper for initializing the tokens state store.
 */
async function initializeMemoryDatabase(context: Context): Promise<any> {
  const memoryDatabase = createMemoryDatabase(context, config.data.redis.tokens);
  await memoryDatabase.connect();
  return memoryDatabase;
}

/**
 * initializeDataStreaming
 *
 * Factory helper for initializing the Kafka publisher.
 */
async function initializeDataStreaming(context: Context): Promise<any> {
  const publisher = await createPublisher(context);
  await publisher.connectPublisher();
  return publisher;
}

/**
 * createGraphQLServer
 *
 * High-level orchestration factory to bootstrap the entire GraphQL infrastructure.
 */
export const createGraphQLServer = async (context: Context): Promise<GraphqlServer> => {
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('Gateway dependencies loaded successfully');

  await context.database?.connect();

  const memoryDatabase = await initializeMemoryDatabase(context);
  const pubSub = createPubSub(context);
  const dataStreaming = await initializeDataStreaming(context);

  context = { ...context, dataStreaming, pubSub, memoryDatabase };

  const server = new GraphqlServer(context);

  let isShuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    context.logger.info(`Received ${signal}. Starting coordinated shutdown...`);

    const forceExit = setTimeout(() => {
      context.logger.error('Shutdown exceeded timeout; forcing process.exit(1)');
      process.exit(1);
    }, 10000);

    try {
      await server.stop();

      if (context.dataStreaming) {
        await (context.dataStreaming as any).disconnectPublisher();
      }

      await memoryDatabase.disconnect();
      await context.database?.disconnect();

      await deps.close();
      await flushErrors();

      clearTimeout(forceExit);
      context.logger.info('GraphQL Gateway shutdown successfully completed.');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Crash during graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return server;
};
