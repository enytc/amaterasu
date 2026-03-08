// Application imports
import { formatToServicePath } from '@framework/helpers/format-service-name'; // Import utility to convert dot-notation paths (e.g., domains.user) into actual file system paths.

// Module imports
import * as grpc from '@grpc/grpc-js'; // Import core gRPC library for channel management and credentials.
import * as protoLoader from '@grpc/proto-loader'; // Import proto-loader to parse .proto files into dynamic JS objects.
import path from 'path'; // Import path to resolve absolute proto file locations.

/**
 * GrpcClientOptions Interface
 *
 * Defines the required configuration for the gRPC client factory.
 */
export interface GrpcClientOptions {
  /**
   * The logical path to the proto file.
   * WHY: Decouples implementation from the specific file structure, using a namespace-like string.
   */
  protoPath: string;

  /**
   * The destination gRPC server address.
   * WHY: Points the client to the correct network location (service mesh or external IP).
   */
  target: string;

  /**
   * The specific service name defined inside the proto.
   * WHY: A single proto file might contain multiple services; this selects which one to instantiate.
   */
  serviceName: string;

  /**
   * Global deadline/timeout for RPC calls.
   * WHY: Critical for system stability to prevent hanging requests from blocking resources.
   */
  timeoutMs?: number;

  /**
   * Maximum number of retry attempts.
   * WHY: Enhances resilience against transient network blips for idempotent calls.
   */
  maxRetries?: number;
}

/**
 * createGrpcClient Factory
 *
 * HOW IT WORKS:
 * 1. Locates and loads the `.proto` file on disk.
 * 2. Compiles it into a gRPC Client constructor using Reflection.
 * 3. Configures a robust network channel with production-grade keepalives and retry policies.
 * 4. Wraps the raw client in a `Proxy` to provide modern JS features.
 *
 * THE PROXY MAGIC:
 * Synchronous gRPC methods in Node are natively callback-based. This factory intercepts every call,
 * injects a default deadline (timeout), and returns a `Promise`.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Modern Developer Experience:** Allows using `await client.myMethod(data)` instead of nested callbacks.
 * 2. **Operational Resilience:** Built-in keepalives (pings) prevent AWS/GCP load balancers from killing connections, which is a common source of 502/504 errors in production.
 * 3. **Observability:** Centralizes the injection of deadlines, ensuring no RPC call can hang indefinitely.
 *
 * @param options The configuration parameters.
 * @returns A promisified, production-ready gRPC client instance.
 */
export const createGrpcClient = async <T = any>(options: GrpcClientOptions): Promise<T> => {
  // Convert dot-notation (a.b.c) to file path (a/b/c).
  const formattedProtoPath = formatToServicePath(options.protoPath);
  const fullPath = path.join(process.cwd(), `${formattedProtoPath}.proto`);

  // 1. Load the proto file with specific options for better JS compatibility.
  const packageDefinition = await protoLoader.load(fullPath, {
    keepCase: true, // Preserve original field names from .proto for consistency with the domain logic.
    longs: String, // Treat 64-bit integers as strings to avoid precision loss in JS.
    enums: String, // Use string representation for enums to improve readability in logs/code.
    defaults: true, // Include default values for missing fields to avoid undefined errors.
    oneofs: true, // Properly handle protobuf 'oneof' fields.
  });

  const grpcObject = grpc.loadPackageDefinition(packageDefinition);

  // 2. Recursive search to find the Service constructor in the nested protobuf package structure.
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

  // 3. Configure production-grade channel options for inter-service communication.
  const channelOptions: grpc.ChannelOptions = {
    // Actively keep the connection alive to prevent middle-boxes (firewalls/proxies) from dropping idle sockets.
    'grpc.keepalive_time_ms': 30000,
    'grpc.keepalive_timeout_ms': 10000,
    'grpc.keepalive_permit_without_calls': 1,
    // Manage reconnect attempts to prevent overwhelming a restarting server.
    'grpc.initial_reconnect_backoff_ms': 1000,
    'grpc.max_reconnect_backoff_ms': 5000,
    // Enable client-side transparent retries.
    'grpc.enable_retries': 1,
  };

  // 4. Define a standard retry policy for common temporary failure codes.
  const maxRetries = options.maxRetries ?? 3;
  const serviceConfig = {
    methodConfig: [
      {
        name: [{}], // Apply the policy to all methods in the service.
        retryPolicy: {
          maxAttempts: maxRetries,
          initialBackoff: '0.1s',
          maxBackoff: '1s',
          backoffMultiplier: 2,
          retryableStatusCodes: [
            grpc.status.UNAVAILABLE, // Server is down or restarting.
            grpc.status.DEADLINE_EXCEEDED, // Request timed out, worth a retry.
            grpc.status.INTERNAL, // Something went wrong on the server, might be transient.
          ],
        },
      },
    ],
  };

  channelOptions['grpc.service_config'] = JSON.stringify(serviceConfig);

  // 5. Instantiate the raw client using insecure credentials (standard for internal ClusterIP comms).
  const client = new ServiceConstructor(
    options.target,
    grpc.credentials.createInsecure(), // Security: Within a VPC, unencrypted traffic is acceptable for performance; use TLS for external.
    channelOptions,
  );

  const defaultTimeoutMs = options.timeoutMs ?? 30000;

  // 6. Return a Proxy that wraps the client to provide Promisification and automatic Deadline injection.
  const handler = {
    get(target: any, prop: string) {
      const originalMethod = target[prop];

      // We only wrap standard RPC methods (excluding internal gRPC state helpers starting with $).
      if (typeof originalMethod === 'function' && !prop.startsWith('$')) {
        return (request: any, metadata?: grpc.Metadata, callOptions?: grpc.CallOptions) => {
          return new Promise((resolve, reject) => {
            // Ensure every request has a hard deadline (timeout).
            const finalCallOptions = callOptions || {};
            if (!finalCallOptions.deadline) {
              const deadline = new Date();
              deadline.setMilliseconds(deadline.getMilliseconds() + defaultTimeoutMs);
              finalCallOptions.deadline = deadline;
            }

            // Ensure metadata is correctly passed for cross-service tracing/auth.
            const finalMetadata = metadata instanceof grpc.Metadata ? metadata : new grpc.Metadata();

            // Execute the raw gRPC method call.
            originalMethod.call(target, request, finalMetadata, finalCallOptions, (error: grpc.ServiceError | null, response: any) => {
              if (error) {
                // Return the structured gRPC error for standardized handling upstream.
                reject(error);
              } else {
                resolve(response);
              }
            });
          });
        };
      }

      // Return static properties or helpers that don't need wrapping.
      return originalMethod;
    },
  };

  return new Proxy(client, handler) as T;
};
