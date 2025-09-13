// Application imports
import config from '@config';
import { Context } from '@framework/interfaces/context';

// Module imports
import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { ApolloServerPluginInlineTrace } from '@apollo/server/plugin/inlineTrace';
import { expressMiddleware } from '@as-integrations/express5';
import { createPubSub } from '@framework/dependencies/pubsub';
import { IResolverContext } from '@framework/interfaces/graphql';
import { makeExecutableSchema } from '@graphql-tools/schema';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import { glob } from 'glob';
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
  }

  public async start() {
    const schema = await this.createSchema();

    const wsServer = new WebSocketServer({
      server: this.httpServer,
      path: '/',
    });

    const serverCleanup = useServer({ schema, context: this.getSubscriptionContext() }, wsServer);

    this.apolloServer = new ApolloServer<IResolverContext>({
      schema,
      status400ForVariableCoercionErrors: true,
      plugins: [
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

  public async getResolvers() {
    const resolvers = {};

    const queryPaths = await glob(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'queries', '*.ts'));
    const mutationPaths = await glob(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'mutations', '*.ts'));
    const subscriptionPaths = await glob(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'subscriptions', '*.ts'));
    const customScalarPaths = await glob(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'scalars', '*.ts'));
    const interfacePaths = await glob(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'interfaces', '*.ts'));
    const unionPaths = await glob(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'unions', '*.ts'));
    const typePaths = await glob(path.join(process.cwd(), 'gateways', config.framework.gateway.name, 'types', '*.ts'));

    return {
      Query: {
        hello: (_: any, { name }: { name?: string }, context: any) => {
          if (!context.user?.isAuthenticated) {
            throw new Error('Unauthorized');
          }
          return `Hello ${name || 'world'}, ${context.user.username}!`;
        },
      },
      Mutation: {
        sendMessage: async (_: any, { message }: { message: string }, context: any) => {
          if (!context.user?.isAuthenticated) {
            throw new Error('Unauthorized');
          }
          //await this.context.pubSub.publish('POST_CREATED', { postCreated: post });
          return true;
        },
      },
      Subscription: {
        postCreated: {
          subscribe: () => {},
        },
      },
    };
  }

  public getRequestContext() {
    return async ({ req }: { req: express.Request }) => {
      const token = req.headers.authorization || '';

      const user = await this.authenticate(token);

      return { context: this.context, token, user };
    };
  }

  public getSubscriptionContext() {
    return async (ctx: any) => {
      const token = ctx.connectionParams?.authorization as string | undefined;

      const user = await this.authenticate(token);

      if (user === null && token === undefined) {
        this.context.logger.warn('WebSocket connection without authorization token.');
      }

      return { context: this.context, token, user };
    };
  }

  public async authenticate(token: string | undefined) {
    if (token) {
      return { isAuthenticated: true, username: 'placeholderUser' };
    }

    return null;
  }
}

export const createGraphQLServer = async (context: Context): Promise<GraphqlServer> => {
  const pubSub = createPubSub(context);

  context = { ...context, pubSub };

  const server = new GraphqlServer(context);

  return server;
};
