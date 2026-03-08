/**
 * @file GraphqlServer.ts
 * @description Mission-critical Apollo Server implementation for the Amaterasu ecosystem.
 * This server is designed for high-scale production environments, featuring distributed rate limiting,
 * advanced security hardening, and robust observability.
 */

// Application imports
import config from '@config/configuration';
import { createMemoryDatabase } from '@framework/dependencies/memory';
import { maskData } from '@framework/helpers/mask-data'; // WHY: Security: Mask sensitive fields in logs.
import { Context } from '@framework/interfaces/context';
import { ICurrentUser } from '@framework/interfaces/current-user';
import { IMutationResolver, IQueryResolver, IResolver, IResolverContext, ISubscriptionResolver } from '@framework/interfaces/graphql';

// Module imports
import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { ApolloServerPluginInlineTrace } from '@apollo/server/plugin/inlineTrace';
import { expressMiddleware } from '@as-integrations/express5';
import { captureException, flushErrors, setupRequestHandler } from '@framework/dependencies/error-reporter';
import { createPubSub } from '@framework/dependencies/pubsub';
import { authDirectiveTransformer, roleDirectiveTransformer } from '@framework/graphql/directives';
import { getHealthStatus } from '@framework/graphql/health-check';
import { getAuthKeys } from '@framework/helpers/auth-keys';
import { verifyJWS } from '@framework/helpers/jws';
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error';
import { createPublisher } from '@framework/kafka/consumer';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { Role } from '@prisma/client';
import { createDependencies } from '@shared/dependencies';
import { createDataLoaders } from '@shared/helpers/dataloaders';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import requestID from 'express-request-id';
import fs from 'fs';
import { glob } from 'glob';
import depthLimit from 'graphql-depth-limit';
import { withFilter } from 'graphql-subscriptions';
import { useServer } from 'graphql-ws/use/ws';
import helmet from 'helmet';
import http from 'http';
import path from 'path';
import { RedisStore } from 'rate-limit-redis';
import { createClient, RedisClientType } from 'redis';
import { WebSocketServer } from 'ws';

/**
 * @class GraphqlServer
 * @description Encapsulates the Express and Apollo Server instances with production-grade configurations.
 */
export class GraphqlServer {
  public readonly app: express.Application;
  public readonly httpServer: http.Server;
  public readonly context: Context;
  public apolloServer!: ApolloServer<IResolverContext>;
  private rateLimitClient?: RedisClientType;

  /**
   * Initializes the server with basic HTTP hardening and high-load optimizations.
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;
    this.app = express();

    /**
     * Security: trust proxy is essential when running behind a Load Balancer (e.g. Nginx, Cloudflare).
     * This ensures req.ip correctly identifies the client rather than the proxy.
     */
    this.app.set('trust proxy', 1);
    this.httpServer = http.createServer(this.app);

    /**
     * Performance: Configure keep-alive and headers timeouts to be slightly higher than the proxy.
     * Prevents "race condition" 502/503 errors during connection reuse.
     */
    this.httpServer.keepAliveTimeout = 65000;
    this.httpServer.headersTimeout = 66000;

    // Sentry/Error reporting request handler
    setupRequestHandler(this.app);
  }

  /**
   * Orchestrates the startup of the GraphQL engine, WebSockets, and Redis clients.
   */
  public async start() {
    const schema = await this.createSchema();

    /**
     * WebSocket Server setup for GraphQL Subscriptions.
     * Runs on the same port as the HTTP server via protocol upgrade.
     */
    const wsServer = new WebSocketServer({
      server: this.httpServer,
      path: '/graphql',
    });

    /**
     * Server cleanup plugin for WS to handle disposals during restarts/shutdowns.
     */
    const serverCleanup = useServer(
      {
        schema,
        context: this.getSubscriptionContext(),
        onConnect: async () => {
          // WebSocket connection established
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
     * Plugin: RequestLogger
     * Logs incoming operations (Query/Mutation) and variables for observability.
     * Skips IntrospectionQuery to reduce log noise.
     */
    const RequestLoggerPlugin = {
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

    /**
     * Apollo Server Core Configuration
     * Hardened for production with depth limits, disabled introspection in prod, and masked errors.
     */
    this.apolloServer = new ApolloServer<IResolverContext>({
      schema,
      introspection: !config.core.environment.isProd,
      csrfPrevention: true,
      cache: 'bounded',
      stopOnTerminationSignals: false, // Explicitly disabled to allow our custom graceful shutdown logic.
      validationRules: [depthLimit(10)], // DoS protection against deeply nested queries.
      includeStacktraceInErrorResponses: !config.core.environment.isProd,
      formatError: (formattedError, error) => {
        this.context.logger.error(error, 'GraphQL Execution Error');

        // Allow errors marked as 'public' to pass through with original messages.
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
              expectedOutcome:
                'The GraphQL query or mutation should have traversed the entire resolver chain, accurately resolving all requested entity fields and returning a fully typed, validated JSON response payload back to the frontend/client.',
              possibleCauses:
                '1. A resolver threw an unhandled exception. 2. Invalid GraphQL query structure bypassing validation. 3. Database or downstream API timeout. 4. Context creation failure.',
            },
          },
          extra: {
            graphqlQuery: formattedError.path,
            graphqlLocations: formattedError.locations,
            originalError: error,
          },
        });

        /**
         * Security: In production, never leak internal details.
         * Return a generic message and provide an errorId for internal tracking.
         */
        return {
          message: 'Internal Server Error',
          extensions: {
            code: 'INTERNAL_SERVER_ERROR',
            errorId: errorID,
          },
        };
      },
      plugins: [
        RequestLoggerPlugin,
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
        /**
         * Security Plugin: Field Suggestions Masker
         * Prevents schema mining by masking "Did you mean...?" suggestions in production.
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
        ApolloServerPluginInlineTrace({
          includeErrors: { transform: (err) => (config.core.environment.isProd ? null : err) },
        }),
      ],
    });

    await this.apolloServer.start();

    /**
     * Distributed Rate Limiting setup.
     * Only initialized in production to sync limits across multiple horizontal instances.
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

        // Start manual heartbeat to prevent idle timeouts.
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

    this.applyMiddlewares();

    const host = config.core.network.host;
    const port = config.core.network.port;

    await new Promise<void>((resolve) => this.httpServer.listen(port, host, resolve));

    this.context.logger.info(`GraphQL server ready at http://${host}:${port}`);
    this.context.logger.info(`Subscriptions ready at ws://${host}:${port}`);
  }

  /**
   * Graceful Shutdown Procedure
   * Hierarchical closure: Server -> Redis -> HTTP
   */
  public async stop() {
    this.context.logger.info('Stopping GraphQL server...');

    try {
      if (this.apolloServer) {
        await this.apolloServer.stop();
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

      this.context.logger.info('GraphQL server stopped successfully');
    } catch (error) {
      this.context.logger.error(error, 'Error during GraphQL server stop');
      throw error;
    }
  }

  /**
   * Express Middleware Pipeline
   * Ordered for performance and security: Compression -> CORS -> Security Headers -> Rate Limit -> Apollo
   */
  public applyMiddlewares() {
    this.app.use(compression());

    const corsOptions = {
      origin: config.gateway.cors.origin,
      methods: 'GET,POST,OPTIONS',
      optionsSuccessStatus: 200,
    };

    this.app.use(cors(corsOptions));

    if (config.core.environment.isProd) {
      this.app.use(helmet()); // Sets various HTTP headers for security (CSP, HSTS, etc.)
    }

    this.app.use(express.json());
    this.app.use(requestID()); // Injects a unique requestId into every request.

    // Health check endpoint for Orchestrator (K8s/ALB)
    this.app.get('/healthz', getHealthStatus);

    // Endpoint to retrieve public JWS keys for third-party verification.
    this.app.get('/jwks', (req, res) => getAuthKeys(req, res));

    /**
     * Production Rate Limiter (Distributed)
     * Uses Redis store to track quotas across all nodes.
     * 10x higher quota for authenticated users to prioritize real customers.
     */
    if (config.core.environment.isProd && this.rateLimitClient) {
      this.app.use(
        '/graphql',
        rateLimit({
          windowMs: 15 * 60 * 1000,
          max: (req: express.Request) => {
            if (req.headers.authorization) {
              return 1000;
            }
            return 100;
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

    /**
     * Final integration of Apollo Server with Express.
     */
    this.app.use(
      '/graphql',
      expressMiddleware(this.apolloServer, {
        context: this.getRequestContext(),
      }),
    );
  }

  /**
   * Compiles the GraphQL Schema by reading the .graphql file and loading all resolvers.
   */
  public async createSchema() {
    const typeDefs = await fs.promises.readFile(path.join(process.cwd(), 'gateways', config.gateway.name, 'schema.graphql'), 'utf-8');

    let schema = makeExecutableSchema({
      typeDefs,
      resolvers: await this.getResolvers(),
    });

    // Apply directive transformers for Auth and RBAC
    schema = authDirectiveTransformer(schema);
    schema = roleDirectiveTransformer(schema);

    return schema;
  }

  /**
   * Registers Avro schemas for Kafka data streaming if required by resolvers.
   * @param schemas List of schema names to register.
   */
  public async registerSchemas(schemas: Array<string>) {
    await this.context.dataStreaming?.registerSchemas(schemas);
  }

  /**
   * Autoloads all resolvers (Queries, Mutations, Subscriptions) from the gateway directory.
   */
  public async getResolvers() {
    let resolvers: Record<string, any> = {};

    const queryPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/queries/*.ts`);
    const mutationPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/mutations/*.ts`);
    const subscriptionPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/subscriptions/*.ts`);
    const customScalarPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/scalars/*.ts`);
    const interfacePaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/interfaces/*.ts`);
    const unionPaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/unions/*.ts`);
    const typePaths = await glob(`${process.cwd()}/gateways/${config.gateway.name}/types/*.ts`);

    const getQueryResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      const type = 'Query';

      obj[type] = {};

      for (const p of paths) {
        const Resolver = await import(p);
        const resolverInstance: IQueryResolver = new Resolver.default();

        await this.registerSchemas(resolverInstance.useSchemas);

        obj[type][resolverInstance.name] = resolverInstance.resolve;
      }

      if (Object.keys(obj[type]).length === 0) {
        delete obj[type];
      }

      return obj;
    };

    const getMutationResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      const type = 'Mutation';

      obj[type] = {};

      for (const p of paths) {
        const Resolver = await import(p);
        const resolverInstance: IMutationResolver = new Resolver.default();

        await this.registerSchemas(resolverInstance.useSchemas);

        obj[type][resolverInstance.name] = resolverInstance.resolve;
      }

      if (Object.keys(obj[type]).length === 0) {
        delete obj[type];
      }

      return obj;
    };

    const getSubscriptionResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      const type = 'Subscription';

      obj[type] = {};

      for (const p of paths) {
        const Resolver = await import(p);
        const resolverInstance: ISubscriptionResolver = new Resolver.default();

        const resolverParams = resolverInstance.useFilter();

        const resolverHandler = withFilter(resolverParams.iterator, resolverParams.filter);

        obj[type][resolverInstance.name] = { subscribe: resolverHandler };
      }

      if (Object.keys(obj[type]).length === 0) {
        delete obj[type];
      }

      return obj;
    };

    const getTypeResolvers = async (paths: Array<string>, obj: Record<string, any>): Promise<Record<string, any>> => {
      for (const p of paths) {
        const Resolver = await import(p);
        const resolverInstance: IResolver = new Resolver.default();

        obj[resolverInstance.name] = resolverInstance.resolve();
      }

      return obj;
    };

    resolvers = await getTypeResolvers(customScalarPaths, resolvers);
    resolvers = await getTypeResolvers(interfacePaths, resolvers);
    resolvers = await getTypeResolvers(unionPaths, resolvers);
    resolvers = await getTypeResolvers(typePaths, resolvers);
    resolvers = await getQueryResolvers(queryPaths, resolvers);
    resolvers = await getMutationResolvers(mutationPaths, resolvers);
    resolvers = await getSubscriptionResolvers(subscriptionPaths, resolvers);

    if (!resolvers.Query && !resolvers.Mutation && !resolvers.Subscription) {
      throw new Error('At least one Query, Mutation or Subscription resolver is required.');
    }

    return resolvers;
  }

  /**
   * Generates the context for each HTTP request.
   * Handles authentication, locale setting, and DataLoader initialization.
   */
  public getRequestContext() {
    return async ({ req }: { req: any }) => {
      const context = { ...this.context };
      const token = req.headers.authorization || '';
      const locale = req.headers['accept-language'] || '';
      const idempotencyKey = (req.headers['x-idempotency-key'] as string) || '';
      const query = req.body?.query || '';
      const requestId = req.id;

      const user = await this.authenticate(token, query);

      if (locale) {
        context.i18n?.setLocale(locale);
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

  /**
   * Generates the context for WebSocket subscriptions.
   */
  public getSubscriptionContext() {
    return async (ctx: any) => {
      const context = { ...this.context };
      const token = ctx.connectionParams?.authorization as string | '';
      const locale = ctx.connectionParams?.acceptLanguage as string | '';
      const idempotencyKey = (ctx.connectionParams?.xIdempotencyKey as string) || '';
      const query = ctx.payload?.query || '';

      const user = await this.authenticate(token, query);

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
   * Authenticates a user via JWS and checks for JTI revocation.
   * @param token The JWS token.
   * @param query The GraphQL query string.
   */
  public async authenticate(token: string, query?: string) {
    if (query?.includes('IntrospectionQuery')) {
      return null;
    }

    // Authenticating request

    const verified = await verifyJWS(token);

    if (verified) {
      // Token signature verified

      /**
       * Security: Revocation check.
       * Even if the token is cryptographically valid, we check if its JTI is in our Redis blacklist (logout store).
       */
      if (verified.payload.jti) {
        const exists = await this.context.memoryDatabase?.exists(verified.payload.jti);

        if (exists) {
          this.context.logger.warn({ jti: verified.payload.jti }, 'JTI from token was revoked');

          throwGraphQLError({
            message: 'Invalid token',
            code: 'UNAUTHENTICATED',
            type: 'INVALID_TOKEN_ERROR',
            displayable: true,
          });
        }
      }

      // Authentication successful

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
 * Bootstraps the entire GraphQL Server ecosystem.
 * Factory pattern used for clean dependency injection and life-cycle management.
 */
export const createGraphQLServer = async (context: Context): Promise<GraphqlServer> => {
  const deps = createDependencies(context);

  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Establish all infrastructure connections
  await context.database?.connect();

  const memoryDatabase = createMemoryDatabase(context, config.data.redis.tokens);

  await memoryDatabase.connect();

  const pubSub = createPubSub(context);

  const publisher = await createPublisher(context);

  await publisher.connectPublisher();

  context = { ...context, dataStreaming: publisher, pubSub, memoryDatabase };

  const server = new GraphqlServer(context);

  let isShuttingDown = false;

  /**
   * MISSION CRITICAL: Graceful Shutdown implementation.
   * Handles OS termination signals to ensure zero-downtime deployments and data integrity.
   */
  const gracefulShutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    context.logger.info(`Received ${signal}. Shutting down GraphQL server gracefully...`);

    /**
     * Watchdog: Hard exit after 10s if the server hangs during drainage.
     */
    const forceExit = setTimeout(() => {
      context.logger.error('Shutdown timed out, forcing exit');
      process.exit(1);
    }, 10000);

    try {
      // 1. Drain Apollo and HTTP Ingress
      await server.stop();

      // 2. Disconnect from Message Bus
      if (context.dataStreaming) {
        await (context.dataStreaming as any).disconnectPublisher();
      }

      // 3. Disconnect from State Stores
      await memoryDatabase.disconnect();
      await context.database?.disconnect();

      // 4. Final dependencies and logger flush
      await deps.close();
      await flushErrors();

      clearTimeout(forceExit);
      context.logger.info('GraphQL server shutdown complete');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  // Listen for Orchestrator (K8s/Docker) termination signals.
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return server;
};
