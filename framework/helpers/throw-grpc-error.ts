import * as grpc from '@grpc/grpc-js';

export type GrpcErrorParams = {
  message: string;
  code?: grpc.status; // Optional standard gRPC status code
  customCode: string; // The application-specific string code (e.g., 'INVALID_TOKEN_ERROR')
  type: string; // The category of the error
  displayable: boolean; // Indicates if the message can be shown to the end user
  issues?: Record<string, any>; // Detailed validation or context issues
};

/**
 * Custom error class to hold gRPC specific data so the server middleware can extract it.
 */
export class GrpcApplicationError extends Error {
  public readonly code: grpc.status;
  public readonly metadata: grpc.Metadata;

  constructor(params: GrpcErrorParams) {
    super(params.message);
    this.name = 'GrpcApplicationError';

    // Map the status, defaulting to INTERNAL if not provided
    this.code = params.code ?? grpc.status.INTERNAL;

    // Create and populate the metadata object
    this.metadata = new grpc.Metadata();
    this.metadata.set('x-error-code', params.customCode);
    this.metadata.set('x-error-type', params.type);
    this.metadata.set('x-error-displayable', params.displayable ? 'true' : 'false');

    if (params.issues) {
      // Stringify complex issues to send as a metadata header
      this.metadata.set('x-error-issues', JSON.stringify(params.issues));
    }
  }
}

/**
 * Helper to throw a structured gRPC error that includes detailed metadata.
 * This pattern aligns with the throwGraphQLError helper but uses gRPC Metadata.
 *
 * @param params The error details.
 * @throws {GrpcApplicationError}
 */
export const throwGrpcError = (params: GrpcErrorParams): never => {
  throw new GrpcApplicationError(params);
};
