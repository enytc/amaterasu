// Application imports
import { Context } from '@framework/interfaces/context';

/**
 * IGrpcServer Interface
 *
 * Defines the contract for the high-level gRPC wrapper.
 */
export interface IGrpcServer {
  /**
   * Starts the gRPC server.
   */
  start: () => Promise<void>;

  /**
   * Gracefully shuts down the gRPC server.
   */
  stop: () => Promise<void>;
}

/**
 * IGrpcService Interface
 *
 * Contract for a gRPC Service (Business Logic).
 * Implementing classes handle the specific processing for a given domain/service.
 */
export interface IGrpcService {
  /**
   * The name of the service (must match the gRPC service definition).
   */
  readonly name: string;

  /**
   * List of paths to the proto files this service implements.
   * e.g., ['framework/system/protos/hello']
   */
  readonly useProtos: Array<string>;

  /**
   * List of Avro schema paths if the service needs to publish messages via Kafka.
   */
  readonly useSchemas: Array<string>;

  /**
   * Indicates if the service requires the memory database.
   */
  readonly requireMemoryDatabase?: boolean;

  /**
   * The name of the memory database to use (e.g., 'cache', 'audit').
   */
  readonly memoryDatabaseName?: string;

  /**
   * Indicates if the service requires the primary SQL database.
   */
  readonly requireDatabase?: boolean;

  /**
   * Indicates if the service requires a Kafka publisher for data streaming.
   */
  readonly requireDataStreaming?: boolean;

  /**
   * The actual implementation of the gRPC methods.
   * This object should map the rpc method names to their handler functions.
   *
   * HOW IT WORKS (Magic Promisification):
   * Handlers are now designed to return the response object directly (or a Promise of it).
   * The framework wrapper automatically handles the gRPC callback logic under the hood.
   *
   * @param context The application context (injected automatically).
   * @param request The deserialized request body.
   * @param call The raw gRPC call object (useful for reading metadata or handling streams).
   */
  readonly handlers: Record<string, (context: Context, request: any, call: any) => Promise<any> | any>;
}
