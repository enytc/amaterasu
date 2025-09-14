// Application imports
import config from '@config/configuration';
import { Context } from '@framework/interfaces/context';

// Module imports
import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { ApolloServerPluginInlineTrace } from '@apollo/server/plugin/inlineTrace';
import { expressMiddleware } from '@as-integrations/express5';
import { captureException, flushErrors, setupRequestHandler } from '@framework/dependencies/error-reporter';
import { createPubSub } from '@framework/dependencies/pubsub';
import { IMutationResolver, IQueryResolver, IResolver, IResolverContext, ISubscriptionResolver } from '@framework/interfaces/graphql';
import { createPublisher } from '@framework/kafka/consumer';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { createDependencies } from '@shared/dependencies';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import requestID from 'express-request-id';
import fs from 'fs';
import { glob } from 'glob';
import { withFilter } from 'graphql-subscriptions';
import { useServer } from 'graphql-ws/use/ws';
import http from 'http';
import path from 'path';
import { WebSocketServer } from 'ws';

export class GraphqlServer {
  public readonly app: express.Application;
  public readonly httpServer: http.Server;
  public readonly context: Context;
  public apolloServer!: ApolloServer<IResolverContext>;

  constructor(context: Context) {
    this.context = context;
    this.app = express();
    this.httpServer = http.createServer(this.app);

    setupRequestHandler(this.app);
  }

  public async start() {
    const schema = await this.createSchema();

    const wsServer = new WebSocketServer({
      server: this.httpServer,
      path: '/',
    });

    const serverCleanup = useServer({ schema, context: this.getSubscriptionContext() }, wsServer);

    const RequestLoggerPlugin = {
      // Fires whenever a GraphQL request is received from a client.
      requestDidStart: async (requestContext: any) => {
        if (requestContext.request.operationName !== 'IntrospectionQuery') {
          this.context.logger.debug(`GraphQL request started with: ${requestContext.request.query} and variables: ${JSON.stringify(requestContext.request.variables)}`);
        }
      },
    };

    this.apolloServer = new ApolloServer<IResolverContext>({
      schema,
      status400ForVariableCoercionErrors: true,
      formatError: (formattedError, error) => {
        this.context.logger.error(error, 'An error has occurred in the graphql server');

        const genericErrorMessage = 'Internal Server Error!';

        if (formattedError.extensions?.public) {
          if (error instanceof Error) {
            return {
              ...formattedError,
              message: error.message || genericErrorMessage,
            };
          }
        }

        const errorID = captureException(error);

        this.context.logger.error({ error_id: errorID }, 'Error sent to error reporter');

        return {
          ...formattedError,
          message: genericErrorMessage,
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
        ApolloServerPluginInlineTrace(),
      ],
    });

    await this.apolloServer.start();

    this.applyMiddlewares();

    const host = config.framework.gateway.host;
    const port = config.framework.gateway.port;

    await new Promise<void>((resolve) => this.httpServer.listen(port, host, resolve));

    this.context.logger.info(`GraphQL server ready at http://${host}:${port}`);
    this.context.logger.info(`Subscriptions ready at ws://${host}:${port}`);
  }

  public async stop() {
    if (this.apolloServer) {
      await this.apolloServer.stop();
    }

    this.httpServer.close();
  }

  public applyMiddlewares() {
    const corsOptions = {
      origin: config.framework.gateway.cors.origin,
      methods: 'GET,POST,OPTIONS',
      optionsSuccessStatus: 200, // some legacy browsers (IE11, various SmartTVs) choke on 204
    };

    this.app.use(cors(corsOptions));
    this.app.use(express.json());
    this.app.use(requestID());

    this.app.use(
      '/',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 100,
        message: 'Too many requests, please try again later.',
      }),
    );

    this.app.use(
      '/',
      expressMiddleware(this.apolloServer, {
        context: this.getRequestContext(),
      }),
    );
  }

  public async createSchema() {
    const typeDefs = await fs.promises.readFile(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'schema.graphql'), 'utf-8');

    return makeExecutableSchema({
      typeDefs,
      resolvers: await this.getResolvers(),
    });
  }

  public async registerSchemas(schemas: Array<string>) {
    this.context.logger.info('Registering schemas...');

    await this.context.dataStreaming?.registerSchemas(schemas);

    this.context.logger.info('Schemas registered');
  }

  public async getResolvers() {
    let resolvers: Record<string, any> = {};

    const queryPaths = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/queries/*.ts`);
    const mutationPaths = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/mutations/*.ts`);
    const subscriptionPaths = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/subscriptions/*.ts`);
    const customScalarPaths = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/scalars/*.ts`);
    const interfacePaths = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/interfaces/*.ts`);
    const unionPaths = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/unions/*.ts`);
    const typePaths = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/types/*.ts`);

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

  public getRequestContext() {
    return async ({ req }: { req: express.Request }) => {
      const token = req.headers.authorization || '';
      const locale = req.headers['accept-language'] || '';

      const user = await this.authenticate(token);

      if (locale) {
        this.context.i18n?.setLocale(locale);
      }

      return { context: this.context, token, user };
    };
  }

  public getSubscriptionContext() {
    return async (ctx: any) => {
      const token = ctx.connectionParams?.authorization as string | '';
      const locale = ctx.connectionParams?.accept_language as string | '';

      const user = await this.authenticate(token);

      if (user === null && token === undefined) {
        this.context.logger.warn('WebSocket connection without authorization token.');
      }

      if (locale) {
        this.context.i18n?.setLocale(locale);
      }

      return { context: this.context, token, user };
    };
  }

  public async authenticate(token: string) {
    if (token) {
      return { isAuthenticated: true, username: 'placeholderUser' };
    }

    return null;
  }
}

export const createGraphQLServer = async (context: Context): Promise<GraphqlServer> => {
  const deps = createDependencies(context);

  context = await deps.load();

  await context.database?.connect();

  const pubSub = createPubSub(context);

  const publisher = await createPublisher(context);

  await publisher.connectPublisher();

  context = { ...context, dataStreaming: publisher, pubSub };

  const server = new GraphqlServer(context);

  const gracefulShutdown = async () => {
    context.logger.info('Shutting down GraphQL server gracefully...');

    try {
      server.stop();
      publisher.disconnectPublisher();
      await deps.close();
      await flushErrors();

      context.logger.info('GraphQL server shutdown complete');
    } catch (error) {
      context.logger.error(error, 'Error while stopping server');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return server;
};
