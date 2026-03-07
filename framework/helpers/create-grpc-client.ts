// Application imports
import { formatToServicePath } from '@framework/helpers/format-service-name';

// Module imports
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import path from 'path';

/**
 * GrpcClientOptions Interface
 *
 * Configuration options for creating a gRPC client.
 */
export interface GrpcClientOptions {
  /**
   * The namespace-style path to the proto file (e.g., 'domains.system.protos.hello').
   */
  protoPath: string;

  /**
   * The target URL of the gRPC server (e.g., 'system-grpc.amaterasu.svc.cluster.local:50051').
   */
  target: string;

  /**
   * The name of the service definition to extract from the proto file (e.g., 'HelloService').
   */
  serviceName: string;

  /**
   * Global deadline/timeout for all RPC calls made by this client, in milliseconds.
   * Defaults to 5000ms (5 seconds).
   */
  timeoutMs?: number;

  /**
   * Maximum number of retry attempts for idempotent RPC calls.
   * Requires server-side support for standard gRPC retry policies.
   * Defaults to 3.
   */
  maxRetries?: number;
}

/**
 * createGrpcClient Factory
 *
 * HOW IT WORKS:
 * 1. Resolves and loads the proto file using @grpc/proto-loader.
 * 2. Parses the package definition into a gRPC object.
 * 3. Recursively searches the object tree to find the requested Service constructor.
 * 4. Configures a robust, resilient channel with keepalives and a default retry policy.
 * 5. Returns a proxy wrapper around the raw gRPC client.
 *
 * THE PROXY WRAPPER (Battle-Tested Magic):
 * It intercepts all method calls to the client and automatically injects a Deadline
 * (timeout) if one isn't provided. It also converts the standard callback-based
 * gRPC methods into native Promises for a modern, async/await developer experience.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Resilience:** Default keepalives prevent idle connections from being dropped by K8s load balancers.
 * 2. **Safety:** Enforcing deadlines (timeouts) prevents cascading failures where a hanging downstream service exhausts the upstream connection pool.
 * 3. **Developer Experience:** Promisification removes callback hell, making cross-service calls look like standard async functions.
 *
 * @param options The configuration options for the client.
 * @returns A Promisified, deadline-aware gRPC client instance.
 */
export const createGrpcClient = async <T = any>(options: GrpcClientOptions): Promise<T> => {
  const formattedProtoPath = formatToServicePath(options.protoPath);
  const fullPath = path.join(process.cwd(), `${formattedProtoPath}.proto`);

  // 1. Load the proto file with standard options
  const packageDefinition = await protoLoader.load(fullPath, {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
  });

  const grpcObject = grpc.loadPackageDefinition(packageDefinition);

  // 2. Find the Service constructor within the nested package structure
  let ServiceConstructor: any = null;

  const findService = (obj: any): any => {
    for (const key in obj) {
      if (obj[key] && obj[key].service) {
        if (key === options.serviceName) {
          return obj[key];
        }
      } else if (typeof obj[key] === 'object') {
        const found = findService(obj[key]);
        if (found) return found;
      }
    }
    return null;
  };

  ServiceConstructor = findService(grpcObject);

  if (!ServiceConstructor) {
    throw new Error(`gRPC service definition for ${options.serviceName} not found in loaded proto ${fullPath}`);
  }

  // 3. Configure robust channel options
  // These are standard production defaults for Kubernetes/Envoy environments
  const channelOptions: grpc.ChannelOptions = {
    // Send keepalive pings every 30s to keep L4 proxies/NATs from dropping idle connections
    'grpc.keepalive_time_ms': 30000,
    // Wait up to 10s for a keepalive ping response before considering the connection dead
    'grpc.keepalive_timeout_ms': 10000,
    // Send keepalives even if there are no outstanding RPCs
    'grpc.keepalive_permit_without_calls': 1,
    // Limit initial reconnect backoff to prevent thundering herds
    'grpc.initial_reconnect_backoff_ms': 1000,
    'grpc.max_reconnect_backoff_ms': 5000,
    // Enable default retry policy if the server sends retryable status codes
    'grpc.enable_retries': 1,
  };

  // Setup retry policy via Service Config (JSON string)
  const maxRetries = options.maxRetries ?? 3;
  const serviceConfig = {
    methodConfig: [
      {
        name: [{}], // Apply to all methods by default
        retryPolicy: {
          maxAttempts: maxRetries,
          initialBackoff: '0.1s',
          maxBackoff: '1s',
          backoffMultiplier: 2,
          retryableStatusCodes: [grpc.status.UNAVAILABLE, grpc.status.DEADLINE_EXCEEDED, grpc.status.INTERNAL],
        },
      },
    ],
  };

  channelOptions['grpc.service_config'] = JSON.stringify(serviceConfig);

  // 4. Instantiate the raw client
  const client = new ServiceConstructor(
    options.target,
    grpc.credentials.createInsecure(), // Change to secure channel credentials if using TLS
    channelOptions,
  );

  const defaultTimeoutMs = options.timeoutMs ?? 30000;

  // 5. Wrap the client in a Proxy to automatically promisify methods and inject deadlines
  const handler = {
    get(target: any, prop: string) {
      const originalMethod = target[prop];

      if (typeof originalMethod === 'function' && !prop.startsWith('$')) {
        return (request: any, metadata?: grpc.Metadata, callOptions?: grpc.CallOptions) => {
          return new Promise((resolve, reject) => {
            // Automatically calculate and inject a deadline if one isn't provided
            const finalCallOptions = callOptions || {};
            if (!finalCallOptions.deadline) {
              const deadline = new Date();
              deadline.setMilliseconds(deadline.getMilliseconds() + defaultTimeoutMs);
              finalCallOptions.deadline = deadline;
            }

            // Ensure metadata is properly instantiated
            const finalMetadata = metadata instanceof grpc.Metadata ? metadata : new grpc.Metadata();

            // Execute the raw gRPC callback method
            originalMethod.call(target, request, finalMetadata, finalCallOptions, (error: grpc.ServiceError | null, response: any) => {
              if (error) {
                // Propagate structured errors
                reject(error);
              } else {
                resolve(response);
              }
            });
          });
        };
      }

      // Return non-function properties unmodified (e.g., prototype, internal state)
      return originalMethod;
    },
  };

  return new Proxy(client, handler) as T;
};
