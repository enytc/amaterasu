// Application imports
import config from '@config/configuration';
import { captureException, flushErrors } from '@framework/dependencies/error-reporter';
import { createMemoryDatabase } from '@framework/dependencies/memory';
import { formatToServicePath } from '@framework/helpers/format-service-name';
import { maskData } from '@framework/helpers/mask-data';
import { GrpcApplicationError } from '@framework/helpers/throw-grpc-error';
import { Context } from '@framework/interfaces/context';
import { IGrpcServer, IGrpcService } from '@framework/interfaces/grpc';
import { createPublisher } from '@framework/kafka/consumer';
import { createDependencies } from '@shared/dependencies';

// Module imports
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import path from 'path';

/**
 * GrpcServer Class
 *
 * Implements a production-ready gRPC server.
 * Provides distributed tracing propagation, robust logging with data masking,
 * structured error handling, and dependency injection.
 */
class GrpcServer implements IGrpcServer {
  private readonly context: Context;
  private readonly server: grpc.Server;
  private readonly host: string;
  private readonly port: number;

  constructor(context: Context, host: string, port: number) {
    this.context = context;
    this.server = new grpc.Server();
    this.host = host;
    this.port = port;
  }

  /**
   * Internal helper to wrap service handlers with middlewares.
   * Injecting Context, logging, masking, error handling, and trace propagation.
   */
  private wrapHandler(methodName: string, handler: (context: Context, request: any, call: any) => Promise<any> | any) {
    return async (call: any, callback: any) => {
      const startTime = Date.now();
      const metadata = call.metadata.getMap();

      // Deadline Awareness: Setup cancellation listener
      let isCancelled = false;
      call.on('cancelled', () => {
        isCancelled = true;
        this.context.logger.warn({ methodName }, 'gRPC call was cancelled by client/deadline');
      });

      // Mask sensitive metadata for logging
      const maskedMetadata = maskData(metadata);
      // Mask request payload for logging
      const maskedRequest = maskData(call.request);

      const requestLogger = this.context.logger.child({
        grpc_method: methodName,
        metadata: maskedMetadata,
      });

      requestLogger.debug({ request: maskedRequest }, 'Incoming gRPC request');

      // Create an isolated context for this request
      const requestContext: Context = {
        ...this.context,
        logger: requestLogger,
        requestId: (metadata['x-request-id'] as string) || undefined,
      };

      try {
        // Execute the handler and await its result (Magic Promisification)
        const response = await handler(requestContext, call.request, call);

        // If the call was cancelled while we were processing, don't bother sending the response
        if (isCancelled) {
          return;
        }

        const duration = Date.now() - startTime;
        requestLogger.info({ duration, response: maskData(response) }, 'gRPC handler succeeded');

        callback(null, response);
      } catch (error: any) {
        const duration = Date.now() - startTime;

        if (isCancelled) {
          requestLogger.warn({ error, duration }, 'gRPC handler failed but call was already cancelled');
          return;
        }

        requestLogger.error({ error, duration }, 'gRPC handler failed');
        captureException(error, {
          transactionName: `gRPC: ${methodName}`,
          tags: {
            grpc_method: methodName,
          },
          contexts: {
            'Execution Details': {
              whatsHappening: 'The wrapHandler middleware caught an unhandled exception thrown by the application logic before being sent back to the gRPC client.',
              expectedOutcome: 'The handler should have executed successfully, returning a fully masked, validated gRPC response to the calling client and logging a success message.',
              possibleCauses:
                '1. The domain implementation threw an unexpected error. 2. Database connection failure during the request. 3. Malformed request payload bypassing validation. 4. Downstream service timeout.',
            },
          },
          extra: {
            durationMs: duration,
            request: call.request,
            peer: call.getPeer(),
            isCancelled,
          },
        });

        if (error instanceof GrpcApplicationError) {
          callback({
            code: error.code,
            details: error.message,
            metadata: error.metadata,
          });
        } else {
          // HOW: We create a synthetic GrpcApplicationError for unhandled exceptions
          // so the client receives a consistent metadata structure (x-error-code, etc.).
          const syntheticError = new GrpcApplicationError({
            message: error.message || 'Internal Server Error',
            code: error.code || grpc.status.INTERNAL,
            customCode: 'INTERNAL_SERVER_ERROR',
            type: 'SYSTEM_ERROR',
            displayable: false,
          });

          callback({
            code: syntheticError.code,
            details: syntheticError.message,
            metadata: syntheticError.metadata,
          });
        }
      }
    };
  }

  /**
   * Registers a service implementation to the gRPC server.
   */
  public async registerService(serviceDef: IGrpcService) {
    this.context.logger.info(`Registering gRPC service: ${serviceDef.name}`);

    for (const protoPath of serviceDef.useProtos) {
      const formattedProtoPath = formatToServicePath(protoPath);
      const fullPath = path.join(process.cwd(), `${formattedProtoPath}.proto`);

      const packageDefinition = await protoLoader.load(fullPath, {
        keepCase: true,
        longs: String,
        enums: String,
        defaults: true,
        oneofs: true,
      });

      const grpcObject = grpc.loadPackageDefinition(packageDefinition);

      // We expect the proto definition to map to a specific package
      // For simplicity, we search the parsed object for the Service definition matching the given name
      let serviceConstructor: any = null;

      const findService = (obj: any): any => {
        for (const key in obj) {
          if (obj[key] && obj[key].service) {
            if (key === serviceDef.name) {
              return obj[key].service;
            }
          } else if (typeof obj[key] === 'object') {
            const found = findService(obj[key]);
            if (found) return found;
          }
        }
        return null;
      };

      serviceConstructor = findService(grpcObject);

      if (!serviceConstructor) {
        throw new Error(`gRPC service definition for ${serviceDef.name} not found in loaded proto ${fullPath}`);
      }

      const wrappedHandlers: Record<string, any> = {};

      for (const [methodName, originalHandler] of Object.entries(serviceDef.handlers)) {
        wrappedHandlers[methodName] = this.wrapHandler(methodName, originalHandler);
      }

      this.server.addService(serviceConstructor, wrappedHandlers);
      this.context.logger.info(`Service ${serviceDef.name} registered successfully from ${fullPath}`);
    }
  }

  public async start() {
    return new Promise<void>((resolve, reject) => {
      this.server.bindAsync(
        `${this.host}:${this.port}`,
        grpc.ServerCredentials.createInsecure(), // Change to secure credentials in prod if terminating TLS here
        (err, port) => {
          if (err) {
            this.context.logger.error(err, 'Failed to bind gRPC server');
            return reject(err);
          }
          this.context.logger.info(`gRPC server running at http://${this.host}:${port}`);
          resolve();
        },
      );
    });
  }

  public async stop() {
    this.context.logger.info('Shutting down gRPC server gracefully...');
    return new Promise<void>((resolve) => {
      this.server.tryShutdown(() => {
        this.context.logger.info('gRPC server stopped');
        resolve();
      });
    });
  }
}

/**
 * Factory to create and bootstrap the GrpcServer.
 * Handles dependency injection and dynamic loading of the service implementation.
 *
 * @param context The base application context.
 */
export const createGrpcServer = async (context: Context): Promise<GrpcServer> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading gRPC service implementation...');

  // Dynamically load the gRPC service class based on service name convention.
  const ServiceImpl = await import(path.join(process.cwd(), servicePath));
  const service: IGrpcService = new ServiceImpl.default();

  context.logger.info(`gRPC service ${service.constructor.name} loaded successfully`);

  // 1. Initialize general shared dependencies (DB, i18n, etc.).
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Connect to Primary Database if required.
  if (service.requireDatabase) {
    await context.database?.connect();
  }

  // Connect to Memory Database if required.
  let memoryDatabase = undefined;
  if (service.requireMemoryDatabase) {
    const dbName = service.memoryDatabaseName;
    if (!dbName) {
      throw new Error(`GrpcService ${service.constructor.name} requires a memory database but memoryDatabaseName is not defined.`);
    }
    memoryDatabase = createMemoryDatabase(context, (config.data.redis as any)[dbName]);
    await memoryDatabase.connect();
    context = { ...context, memoryDatabase };
  }

  // Initialize Data Streaming (Kafka) if required.
  let dataStreaming = undefined;
  if (service.requireDataStreaming) {
    context.logger.info('Initializing Kafka publisher for gRPC service...');
    dataStreaming = await createPublisher(context);

    if (service.useSchemas && service.useSchemas.length > 0) {
      context.logger.info('Registering Avro schemas...');
      await dataStreaming.registerSchemas(service.useSchemas);
      context.logger.info('Schemas registered');
    }

    await dataStreaming.connectPublisher();
    context = { ...context, dataStreaming };
  }

  const host = config.core.network.host;
  const port = config.core.network.port;

  const server = new GrpcServer(context, host, port);

  await server.registerService(service);

  // Define graceful shutdown logic.
  const gracefulShutdown = async (signal: string) => {
    context.logger.info(`Received ${signal}. Initiating graceful shutdown...`);

    try {
      await server.stop();
      if (dataStreaming) {
        await dataStreaming.disconnectPublisher();
      }
      if (memoryDatabase) {
        await memoryDatabase.disconnect();
      }
      if (service.requireDatabase) {
        await context.database?.disconnect();
      }
      await deps.close();
      await flushErrors();

      context.logger.info('gRPC server shutdown complete');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Error while stopping gRPC server');
      process.exit(1);
    }
  };

  // Listen for Orchestrator (K8s/Docker) termination signals.
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return server;
};
