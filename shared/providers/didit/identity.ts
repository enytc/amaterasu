// Application imports
import { maskData } from '@framework/helpers/mask-data'; // Helper to sanitize PII from technical logs. WHY: Prevents PII leakage in debug environments.
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Provides access to standard logging and common utilities.
import { IIdentityProvider, IdentitySessionResponse } from '@shared/adapters/identity/interface'; // Identity contract and types. WHY: Defines the schema for our integration.
import { diditConfig } from '@shared/providers/didit/configuration'; // Local Didit environment settings. WHY: Accesses validated API secrets.

/**
 * DiditIdentityProvider
 *
 * Concrete implementation of the 'IIdentityProvider' contract using the Didit.me API.
 */
export class DiditIdentityProvider implements IIdentityProvider {
  private readonly context: Context; // Local reference to the execution context. WHY: Critical for traceable logging.

  /**
   * constructor
   * WHY: Injects context to enable structured, traceable logging of identity interactions.
   */
  constructor(context: Context) {
    // HOW: Assign the core application context to the local instance.
    this.context = context;
  }

  /**
   * createSession
   *
   * Triggers a new identity verification workflow for a user.
   *
   * HOW IT WORKS:
   * 1. Issues a POST request to '/session/' with our API Key and configured Workflow ID.
   * 2. Maps the vendor-specific response into our internal 'IdentitySessionResponse' DTO.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Security:** We only log the masked 'vendorData' to ensure traceability while preventing PII leakage into centralized logs.
   */
  public async createSession(vendorData: string): Promise<IdentitySessionResponse> {
    // HOW: Retrieve credentials via the lazy-loaded configuration proxy.
    const config = diditConfig;

    // HOW: Log the start of the session with masked user data for auditability.
    this.context.logger.debug({ vendorData: maskData(vendorData) }, 'Creating identity verification session with Didit');

    // HOW: Execute the remote call to Didit's session endpoint.
    const response = await fetch(`${config.url}/session/`, {
      method: 'POST', // WHY: Session creation is a stateful operation.
      headers: {
        'x-api-key': config.apiKey, // WHY: Authenticates the request against Didit's system.
        'Content-Type': 'application/json', // WHY: Standard payload format.
      },
      body: JSON.stringify({
        workflow_id: config.workflowId, // HOW: Specifies the exact verification logic to execute.
        vendor_data: vendorData, // HOW: Injects the user's lookup key for later reference in webhooks.
      }),
    });

    // HOW: Validate the response status.
    if (!response.ok) {
      // HOW: Parse error details from the response body.
      const errorBody = await response.json().catch(() => ({}));

      // WHY: Standardizing errors for better observability and troubleshooting.
      // HOW: Log technical failure details to the debug stream.
      this.context.logger.debug({ error: errorBody }, 'Didit session creation technical failure');
      // HOW: Log a clean error summary to the primary log.
      this.context.logger.error({ status: response.status }, 'Didit session creation failed');

      // WHY: Stop execution to prevent processing a failed state.
      throw new Error(`Didit API error ${response.status}`);
    }

    // WHY: Using 'unknown' and casting to ensure we handle the external response safely.
    // HOW: Map the vendor's snake_case keys to local variables.
    const data = (await response.json()) as {
      session_id: string;
      session_token: string;
      verification_url: string;
      status: string;
    };

    // HOW: Package the vendor data into our standardized internal DTO.
    return {
      sessionId: data.session_id, // WHY: Persistent ID for tracking.
      sessionToken: data.session_token, // WHY: Used by frontend SDKs to authenticate users.
      verificationUrl: data.verification_url, // WHY: Directs user to the KYC interface.
      status: data.status, // WHY: Initial state for UI logic.
    };
  }
}
