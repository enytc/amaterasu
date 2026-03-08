// Application imports
import { Context } from '@framework/interfaces/context'; // Import the application context to provide access to shared infrastructure (DB, Logger) during gRPC method execution.

/**
 * IGrpcServer Interface
 *
 * Defines the contract for the high-level gRPC wrapper responsible for starting and stopping the RPC listener.
 *
 * HOW IT WORKS:
 * 1. It encapsulates the complex gRPC Node logic (loading protos, binding credentials, starting the listener).
 * 2. It provides a simple start/stop interface for the main application lifecycle management.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Robust Lifecycle:** Ensures that the listener is only started once all services are correctly registered.
 * 2. **Graceful Termination:** Essential for ensuring that active RPC calls are allowed to complete during a deployment restart.
 */
export interface IGrpcServer {
  /**
   * Starts the gRPC server and begins listening for incoming RPC calls.
   * WHY: Activates the network transport layer for the service.
   */
  start: () => Promise<void>;

  /**
   * Gracefully shuts down the gRPC server, closing all active connections.
   * WHY: Prevents data corruption or dropped requests during service termination.
   */
  stop: () => Promise<void>;
}

/**
 * IGrpcService Interface
 *
 * Contract for a gRPC Service (Business Logic implementation).
 *
 * HOW IT WORKS:
 * 1. Implementing classes define the handlers for all RPC methods declared in the associated `.proto` files.
 * 2. They declare their dependencies (DB, Redis, Kafka) using the `require*` flags.
 * 3. The `handlers` map associates method names with their business logic functions.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Automatic Initialization:** The framework uses the `useProtos` and `useSchemas` flags to pre-load all necessary data contracts.
 * 2. **Performance:** The "Magic Promisification" allows developers to write clean `async/await` code while the framework handles the lower-level gRPC callback logic under the hood.
 * 3. **Resource Management:** `require*` flags ensure that only necessary connection pools are initialized for a given service.
 */
export interface IGrpcService {
  /**
   * The name of the service (must match the gRPC service definition in the proto file).
   * WHY: Binds the implementation class to the correct gRPC service identifier.
   */
  readonly name: string;

  /**
   * List of paths to the proto files this service implements.
   * WHY: Allows the framework to locate and parse the IDL files for method routing and message serialization.
   * e.g., ['framework/system/protos/hello']
   */
  readonly useProtos: Array<string>;

  /**
   * List of Avro schema paths if the service needs to publish messages via Kafka.
   * WHY: Ensures all required Kafka data contracts are ready for use during RPC execution.
   */
  readonly useSchemas: Array<string>;

  /**
   * Indicates if the service requires the memory database (Redis).
   * WHY: Optimization: Only opens Redis connection pools for services that actually need them.
   */
  readonly requireMemoryDatabase?: boolean;

  /**
   * The name of the memory database to use (e.g., 'cache', 'audit').
   * WHY: Allows for multi-tenant or multi-instance Redis targeting within the same application.
   */
  readonly memoryDatabaseName?: string;

  /**
   * Indicates if the service requires the primary SQL database.
   * WHY: Optimization: Prevents unnecessary DB connection overhead for stateless or purely computational services.
   */
  readonly requireDatabase?: boolean;

  /**
   * Indicates if the service requires a Kafka publisher for data streaming.
   * WHY: Optimization: Ensures Kafka Producer connectivity is only established when required.
   */
  readonly requireDataStreaming?: boolean;

  /**
   * The actual implementation of the gRPC methods.
   *
   * HOW IT WORKS (Magic Promisification):
   * 1. Handlers are designed to return the response object directly (or a Promise of it).
   * 2. The framework wrapper automatically handles the gRPC callback logic (`callback(null, response)`) under the hood.
   * 3. This transforms the legacy callback-style gRPC API into a modern, async-friendly interface.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Simplicity:** Reduces boiler-plate code and the risk of "callback-hell" in complex RPC logic.
   * 2. **Safety:** Centralized error handling within the wrapper ensures that exceptions are correctly mapped to gRPC status codes.
   *
   * @param context The application context (injected automatically).
   * @param request The deserialized request body.
   * @param call The raw gRPC call object (useful for reading metadata or handling streams).
   */
  readonly handlers: Record<string, (context: Context, request: any, call: any) => Promise<any> | any>;
}
