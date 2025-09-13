// Application imports
import config from '@config/configuration';
import { createMemoryDatabase } from '@framework/dependencies/memory';
import { IKafkaConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { createPublisher } from '@framework/kafka/consumer';
import { createDependencies } from '@shared/dependencies';

// Module imports
import { captureException, flushErrors } from '@framework/dependencies/error-reporter';
import { serve, ServerType } from '@hono/node-server';
import { glob } from 'glob';
import { Hono, Context as RequestContext } from 'hono';
import { createFactory } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';

class RestServer {
  private readonly context: Context;
  private readonly publisher: IKafkaConsumer;
  private readonly app: Hono;
  private server!: ServerType;

  constructor(context: Context, publisher: IKafkaConsumer) {
    this.context = context;
    this.publisher = publisher;

    this.app = new Hono();

    this.app.use('*', secureHeaders());
    this.app.use('*', requestId({ headerName: 'X-Request-ID' }));
    this.app.use('*', async (c: RequestContext, next) => {
      if (c.req.path === '/favicon.ico') {
        return await next();
      }

      if (config.environment.isProd) {
        if (c.req.path === '/healthz') {
          return await next();
        }
      }

      const requestLogger = this.context.logger.child({
        request_method: c.req.method,
        request_path: c.req.path,
        request_id: c.req.header('X-Request-ID'),
        status_code: c.res.status,
      });

      const start = Date.now();

      await next();

      const end = Date.now();
      const duration = end - start;

      requestLogger.info(`[${c.req.method}] ${c.req.path} ${duration}ms`);
    });
  }

  public async registerRoutes(): Promise<void> {
    const routes: Array<string> = await glob(`${process.cwd()}/gateways/${config.framework.gateway.name}/routes/*.ts`);

    this.context.logger.info('Registering schemas...');

    for (const routePath of routes) {
      const Route = await import(routePath);
      const route = new Route.default(this.context);

      await this.publisher.registerSchemas(route.useSchemas);

      const factory = createFactory();

      const middlewares: Array<ReturnType<typeof factory.createMiddleware>> = [];

      for (const middlewarePath of route.useMiddlewares) {
        const Middleware = await import(middlewarePath);

        const middleware = factory.createMiddleware(async (c, next) => {
          return await Middleware.default(this.context, c, next);
        });

        middlewares.push(middleware);
      }

      const handlers = factory.createHandlers(...(middlewares as [ReturnType<typeof factory.createMiddleware>]), async (c: RequestContext) => {
        this.context.logger.info('Received request, calling request handler...');

        return await route.handler(this.context, c);
      });

      this.app.on(route.method, route.path, ...handlers);

      this.context.logger.info(`Route registered: [${route.method}] ${route.path}`);
    }

    this.context.logger.info('Schemas registered');
  }

  public configureErrorHandling(): void {
    this.app.onError((err, c) => {
      this.context.logger.error(err, 'An error occurred while processing the request');

      if (err instanceof HTTPException) {
        const response = err.getResponse();
        const status = response.status as 400 | 500 | 503;

        return c.json({ error: err.message }, status);
      }

      const errorID = captureException(err);

      this.context.logger.error({ error_id: errorID }, 'Error sent to error reporter');

      return c.json({ error: 'Internal Server Error' }, 500);
    });

    this.app.notFound((c) => c.json({ error: 'Not Found' }, 404));
  }

  public async start(): Promise<ServerType> {
    const host = config.framework.gateway.host;
    const port = config.framework.gateway.port;

    this.server = await new Promise<ServerType>((resolve, reject) => {
      try {
        const server = serve({ fetch: this.app.fetch, port }, () => {
          resolve(server);
        });
      } catch (err) {
        reject(err);
      }
    });

    this.context.logger.info(`HTTP Server ready at http://${host}:${port}`);

    return this.server;
  }

  public async stop(): Promise<void> {
    if (this.server) {
      return await new Promise<void>((resolve, reject) => {
        this.server.close((err?: Error) => {
          if (err) {
            this.context.logger.error(err, 'Error closing HTTP server');

            reject(err);
          } else {
            resolve();
          }
        });
      });
    }
  }

  public getApp(): Hono {
    return this.app;
  }

  public getServer(): ServerType {
    return this.server;
  }

  public async getPublisher(): Promise<IKafkaConsumer> {
    return this.publisher;
  }
}

export const createRestServer = async (context: Context): Promise<RestServer> => {
  const deps = createDependencies(context);

  context = await deps.load();

  const memoryDatabase = createMemoryDatabase(
    context,
    (config.framework.redis as unknown as Record<string, (typeof config.framework.redis)[keyof typeof config.framework.redis]>)[config.framework.gateway.name],
  );

  await memoryDatabase.connect();

  const publisher = await createPublisher(context);

  await publisher.connectPublisher();

  context = { ...context, dataStreaming: publisher, memoryDatabase };

  const restServer = new RestServer(context, publisher);

  restServer.registerRoutes();
  restServer.configureErrorHandling();

  const gracefulShutdown = async () => {
    context.logger.info('Shutting down Rest server gracefully...');

    try {
      await restServer.stop();
      await publisher.disconnectPublisher();
      await memoryDatabase.disconnect();
      await flushErrors();

      context.logger.info('Rest server shutdown complete');
    } catch (error) {
      context.logger.error(error, 'Error while stopping Rest server');
    }

    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  return restServer;
};
