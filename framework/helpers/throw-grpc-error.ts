// Module imports
import * as grpc from '@grpc/grpc-js'; // Import gRPC-js to access standard status codes for inter-service error propagation.

/**
 * GrpcErrorParams Type
 *
 * Defines the parameters for a structured, cross-service application error.
 */
export type GrpcErrorParams = {
  /**
   * Human-readable diagnostic message.
   */
  message: string;

  /**
   * Optional standard gRPC status code (e.g., UNAVAILABLE).
   * WHY: Allows service mesh and proxies (like Envoy) to understand the network-level impact.
   */
  code?: grpc.status;

  /**
   * The application-specific string code (e.g., 'INVALID_TOKEN_ERROR').
   * WHY: Used by the calling service to implement specific programmatic recovery logic.
   */
  customCode: string;

  /**
   * The category of the error (e.g., 'SecurityError').
   */
  type: string;

  /**
   * Flag for showing this to end-users on the client.
   */
  displayable: boolean;

  /**
   * Detailed validation or contextual issues.
   */
  issues?: Record<string, any>;
};

/**
 * GrpcApplicationError Class
 *
 * A specialized Error class that carries gRPC metadata for the server interceptor.
 *
 * HOW IT WORKS:
 * 1. Wraps the message in a standard Error.
 * 2. Maps the application status to a gRPC status.
 * 3. Populates a `grpc.Metadata` object with custom 'x-error-*' headers.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Protocol Consistency:** gRPC errors are delivered via trailers/headers. This class prepares those headers for the framework's gRPC server.
 * 2. **Rich Diagnostics:** By stringifying `issues` into metadata, we allow the consumer to receive complex validation failures without modifying the proto schema.
 */
export class GrpcApplicationError extends Error {
  public readonly code: grpc.status;
  public readonly metadata: grpc.Metadata;

  constructor(params: GrpcErrorParams) {
    super(params.message);
    this.name = 'GrpcApplicationError';

    // Default to INTERNAL if no status is specified, following the principle of least-disclosure for system failures.
    this.code = params.code ?? grpc.status.INTERNAL;

    // Create the metadata transport.
    this.metadata = new grpc.Metadata();
    this.metadata.set('x-error-code', params.customCode);
    this.metadata.set('x-error-type', params.type);
    this.metadata.set('x-error-displayable', params.displayable ? 'true' : 'false');

    if (params.issues) {
      // Serialize complex objects into the metadata header.
      this.metadata.set('x-error-issues', JSON.stringify(params.issues));
    }
  }
}

/**
 * throwGrpcError Helper
 *
 * Standardizes how errors are returned through gRPC service handlers.
 *
 * WHY:
 * 1. **Parity:** Provides an equivalent developer experience to `throwGraphQLError`.
 * 2. **Interruptions:** Aborts the current handler execution immediately with a structured response.
 *
 * @param params The error details.
 * @throws {GrpcApplicationError}
 */
export const throwGrpcError = (params: GrpcErrorParams): never => {
  throw new GrpcApplicationError(params);
};
