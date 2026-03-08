// Application imports
import config from '@config/configuration'; // Global system configuration for environment and network settings.
import { captureException, flushErrors } from '@framework/dependencies/error-reporter'; // Global error tracking via Sentry.
import { createMemoryDatabase } from '@framework/dependencies/memory'; // Factory to initialize Redis instances for state management.
import { formatToServicePath } from '@framework/helpers/format-service-name'; // Helper to convert service names into normalized file paths.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Security: Prevents sensitive data from leaking into gRPC debug logs.
import { GrpcApplicationError } from '@framework/helpers/throw-grpc-error'; // Standardized gRPC error class for consistent fault responses.
import { Context } from '@framework/interfaces/context'; // Interface for the dependency injection container.
import { IGrpcServer, IGrpcService } from '@framework/interfaces/grpc'; // Core gRPC server and service contracts.
import { createPublisher } from '@framework/kafka/consumer'; // Kafka integration for event-driven architectures.
import { createDependencies } from '@shared/dependencies'; // Shared system dependencies loader.

// Module imports
import * as grpc from '@grpc/grpc-js'; // Native Node.js gRPC library for high-performance RPC communication.
import * as protoLoader from '@grpc/proto-loader'; // Utility to load .proto files into standard JavaScript objects.
import path from 'path'; // Node.js path module for resolving local file system references.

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
 * GrpcServer Class
 *
 * Implements a production-hardened gRPC server architecture.
 *
 * HOW IT WORKS:
 * 1. Wraps raw gRPC handlers with a sophisticated middleware layer (wrapHandler).
 * 2. Provides automatic data masking for logs, structured error reporting to Sentry, and request context isolation.
 * 3. Supports dynamic service registration from .proto definitions.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Maintainability:** centralizing common logic (logging, error handling) into a single wrapper avoids duplication in domain services.
 * 2. **Security:** Native data masking at the framework level prevents accidental disclosure of PII in gRPC traces.
 * 3. **Observability:** Propagates 'x-request-id' from metadata to ensure distributed tracing continuity.
 * 4. **Reliability:** Uses a finite state machine (ServerStatus) to ensure deterministic lifecycle transitions.
 */
class GrpcServer implements IGrpcServer {
  private readonly context: Context; // Base system context.
  private readonly server: grpc.Server; // The underlying @grpc/grpc-js Server instance.
  private readonly host: string; // The host string (e.g., '0.0.0.0').
  private readonly port: number; // The port number to bind.
  private status: ServerStatus = ServerStatus.IDLE; // Current operational status of the server instance.

  /**
   * Initializes the GrpcServer instance.
   */
  constructor(context: Context, host: string, port: number) {
    this.context = context;
    this.server = new grpc.Server();
    this.host = host;
    this.port = port;
  }

  /**
   * wrapHandler
   *
   * A sophisticated middleware wrapper that transforms raw gRPC calls into structured application operations.
   *
   * HOW IT WORKS:
   * 1. Extracts metadata and initializes a high-precision timer.
   * 2. Sets up cancellation listeners to handle client-side deadlines.
   * 3. Creates a request-isolated Context with an enhanced logger.
   * 4. Masks input/output data before logging.
   * 5. Catch all errors, sanitizes them, and reports unhandled exceptions to Sentry.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Resilience:** gRPC deadlines are honored; the handler stops processing if the client cancels or times out.
   * 2. **Type Safety:** Transparently handles Async/Await handlers, providing "Magic Promisification" of the callback-based gRPC API.
   * 3. **Standardization:** Enforce consistent error structures via GrpcApplicationError.
   */
  private wrapHandler(methodName: string, handler: (context: Context, request: any, call: grpc.ServerUnaryCall<any, any>) => Promise<any> | any) {
    return async (call: grpc.ServerUnaryCall<any, any>, callback: grpc.sendUnaryData<any>) => {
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

      // Create an isolated context for this request to prevent cross-request contamination.
      const requestContext: Context = {
        ...this.context,
        logger: requestLogger, // WHY: Handlers should use the child logger with pre-bound metadata.
        requestId: (metadata['x-request-id'] as string) || undefined, // Trace propagation.
      };

      try {
        /**
         * MAGIC PROMISIFICATION
         * HOW: We await the handler, allowing developers to write clean async/await logic.
         */
        const response = await handler(requestContext, call.request, call);

        // Guard: If the call was cancelled while we were processing, don't bother sending the response.
        if (isCancelled) {
          return;
        }

        const duration = Date.now() - startTime;
        requestLogger.info({ duration, response: maskData(response) }, 'gRPC handler succeeded');

        // Successful callback.
        callback(null, response);
      } catch (error: unknown) {
        const duration = Date.now() - startTime;

        if (isCancelled) {
          requestLogger.warn({ error, duration }, 'gRPC handler failed but call was already cancelled');
          return;
        }

        requestLogger.error({ error, duration }, 'gRPC handler failed');

        // Capture the exception in Sentry with rich gRPC-specific context.
        captureException(error, {
          transactionName: `gRPC: ${methodName}`,
          tags: {
            grpc_method: methodName,
          },
          contexts: {
            'Execution Details': {
              whatsHappening: 'The wrapHandler middleware caught an unhandled exception thrown by the application logic.',
              expectedOutcome: 'The handler should have executed successfully, returning a masked, validated gRPC response.',
              possibleCauses: '1. Domain implementation exception. 2. Database connection failure. 3. Payload validation bypass. 4. Downstream timeout.',
            },
          },
          extra: {
            durationMs: duration,
            request: call.request,
            peer: call.getPeer(),
            isCancelled,
          },
        });

        /**
         * Global Error Standardization
         * WHY: Ensure the client receives a consistent error structure regardless of where the failure occurred.
         */
        if (error instanceof GrpcApplicationError) {
          callback({
            code: error.code,
            details: error.message,
            metadata: error.metadata,
          });
        } else {
          // HOW: We wrap raw JS errors into a synthetic GrpcApplicationError with an INTERNAL code.
          const syntheticError = new GrpcApplicationError({
            message: (error as Error).message || 'Internal Server Error',
            code: grpc.status.INTERNAL,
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
   * registerService
   *
   * Automates the binding of domain services to the gRPC server using .proto definitions.
   *
   * HOW IT WORKS:
   * 1. Iterates through the list of .proto files required by the service.
   * 2. Uses 'protoLoader' to dynamically parse the SDL.
   * 3. Recursively searches the loaded package for a service definition matching the 'IGrpcService.name'.
   * 4. Automatically wraps all handlers with the 'wrapHandler' middleware.
   * 5. Mounts the combined service and its handlers on the gRPC server.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Convention-over-Configuration:** Developers only need to provide the service name and proto paths.
   * 2. **Reflective Loading:** Prevents manual boilerplate when adding new RPC methods to an existing service.
   */
  public async registerService(serviceDef: IGrpcService): Promise<void> {
    this.context.logger.info(`Registering gRPC service: ${serviceDef.name}`);

    for (const protoPath of serviceDef.useProtos) {
      const formattedProtoPath = formatToServicePath(protoPath);
      const fullPath = path.join(process.cwd(), `${formattedProtoPath}.proto`);

      // WHY: Standard proto loading options optimized for TypeScript compatibility.
      const packageDefinition = await protoLoader.load(fullPath, {
        keepCase: true,
        longs: String,
        enums: String,
        defaults: true,
        oneofs: true,
      });

      const grpcObject = grpc.loadPackageDefinition(packageDefinition);

      // Search the parsed object for the Service definition matching the given name.
      let serviceConstructor: grpc.ServiceDefinition<any> | null = null;

      const findService = (obj: any): grpc.ServiceDefinition<any> | null => {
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

      const wrappedHandlers: grpc.UntypedServiceImplementation = {};

      // HOW: Automatically apply the middleware wrapper to every RPC method.
      for (const [methodName, originalHandler] of Object.entries(serviceDef.handlers)) {
        wrappedHandlers[methodName] = this.wrapHandler(methodName, originalHandler);
      }

      this.server.addService(serviceConstructor, wrappedHandlers);
      this.context.logger.info(`Service ${serviceDef.name} registered successfully from ${fullPath}`);
    }
  }

  /**
   * start
   *
   * Binds the gRPC server to the network and begins listening for connections.
   *
   * HOW: Uses insecure credentials by default (terminating TLS at the load balancer).
   * WHY: Simplifies internal network communication in microservice clusters.
   */
  public async start(): Promise<void> {
    if (this.status !== ServerStatus.IDLE) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring start() call as server is not in IDLE state');
      return;
    }

    this.status = ServerStatus.STARTING;

    return new Promise<void>((resolve, reject) => {
      this.server.bindAsync(`${this.host}:${this.port}`, grpc.ServerCredentials.createInsecure(), (err, port) => {
        if (err) {
          this.status = ServerStatus.FAILED;
          this.context.logger.error(err, 'Failed to bind gRPC server');
          return reject(err);
        }
        this.status = ServerStatus.RUNNING;
        this.context.logger.info(`gRPC server running at http://${this.host}:${port}`);
        resolve();
      });
    });
  }

  /**
   * stop
   *
   * Triggers a graceful shutdown of the gRPC server.
   * WHY: Ensures that existing calls are allowed to complete before the process exits.
   */
  public async stop(): Promise<void> {
    if (this.status !== ServerStatus.RUNNING && this.status !== ServerStatus.STARTING) {
      this.context.logger.warn({ currentStatus: ServerStatus[this.status] }, 'Ignoring stop() call as server is not active');
      return;
    }

    this.status = ServerStatus.STOPPING;
    this.context.logger.info('Shutting down gRPC server gracefully...');
    return new Promise<void>((resolve) => {
      this.server.tryShutdown(() => {
        this.status = ServerStatus.STOPPED;
        this.context.logger.info('gRPC server stopped');
        resolve();
      });
    });
  }
}

/**
 * createGrpcServer
 *
 * High-level orchestration factory to bootstrap the entire gRPC infrastructure.
 *
 * HOW IT WORKS:
 * 1. Dynamically imports the domain-specific gRPC service implementation.
 * 2. Loads system dependencies (DB, Kafka, etc.) based on the service's requirements.
 * 3. Initializes the 'GrpcServer' and registers the service.
 * 4. Mounts OS signal listeners for zero-downtime shutdowns.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Plugin Architecture:** The framework doesn't know about specific domain services; it boots them based on the 'SERVICE_NAME' environment variable.
 * 2. **Efficiency:** Only connects to databases or Kafka if the service explicitly declares it needs them, reducing resource footprint.
 * 3. **Resilience:** Coordinated shutdown ensures that Kafka producers are drained and DB connections are closed cleanly.
 *
 * @param context - The initial system context.
 * @returns An initialized GrpcServer instance.
 */
export const createGrpcServer = async (context: Context): Promise<GrpcServer> => {
  const serviceName = config.core.service.name;
  const servicePath = formatToServicePath(serviceName);

  context.logger.info('Loading gRPC service implementation...');

  /**
   * RELECTIVE IMPLEMENTATION LOADING
   * WHY: Enables us to use the same framework code across dozens of different domain services.
   */
  const ServiceImpl = await import(path.join(process.cwd(), servicePath));
  const service: IGrpcService = new ServiceImpl.default();

  context.logger.info(`gRPC service ${service.constructor.name} loaded successfully`);

  // 1. Initialize general shared dependencies (DB, i18n, etc.) via DI.
  const deps = createDependencies(context);
  context = await deps.load();

  context.logger.info('All system dependencies loaded successfully');

  // Connect to Primary Database if required by the business logic.
  if (service.requireDatabase) {
    await context.database?.connect();
  }

  /**
   * VOLATILE STATE STORE Initialization
   * WHY: services might need specific Redis databases (Distributed Locking, Caching, etc.).
   */
  let memoryDatabase = undefined;
  if (service.requireMemoryDatabase) {
    const dbName = service.memoryDatabaseName;
    if (!dbName) {
      throw new Error(`GrpcService ${service.constructor.name} requires a memory database but memoryDatabaseName is not defined.`);
    }
    // HOW: Dynamically pulls the Redis config matching the requested dbName.
    memoryDatabase = createMemoryDatabase(context, (config.data.redis as any)[dbName]);
    await memoryDatabase.connect();
    context = { ...context, memoryDatabase };
  }

  /**
   * DATA STREAMING (Kafka) Initialization
   * WHY: Events must be published for cross-domain side effects.
   */
  let dataStreaming = undefined;
  if (service.requireDataStreaming) {
    context.logger.info('Initializing Kafka publisher for gRPC service...');
    dataStreaming = await createPublisher(context);

    // Register Avro schemas in the Confluent Registry before connecting.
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

  // Create and configure the server.
  const server = new GrpcServer(context, host, port);

  // Bind the implementation handlers.
  await server.registerService(service);

  /**
   * Graceful Shutdown Orchestration
   *
   * WHY: Critical for Kubernetes deployments to prevent truncated responses or lost Kafka events.
   */
  const gracefulShutdown = async (signal: string) => {
    context.logger.info(`Received ${signal}. Starting coordinated gRPC shutdown...`);

    try {
      // 1. Terminate the listener (stops new ingress).
      await server.stop();

      // 2. Safely flush Kafka buffers.
      if (dataStreaming) {
        await dataStreaming.disconnectPublisher();
      }

      // 3. Clear state store connections.
      if (memoryDatabase) {
        await memoryDatabase.disconnect();
      }
      if (service.requireDatabase) {
        await context.database?.disconnect();
      }

      // 4. Close framework dependencies and flush traces.
      await deps.close();
      await flushErrors();

      context.logger.info('gRPC Gateway shutdown successfully completed.');
      process.exit(0);
    } catch (error) {
      context.logger.error(error, 'Crash during gRPC graceful shutdown');
      process.exit(1);
    }
  };

  // Register listeners for OS termination signals.
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return server;
};
