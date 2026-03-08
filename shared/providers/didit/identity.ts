// Application imports
import { maskData } from '@framework/helpers/mask-data'; // Helper to sanitize PII from technical logs.
import { Context } from '@framework/interfaces/context'; // Universal execution context.
import { IIdentityProvider, IdentitySessionResponse } from '@shared/adapters/identity/interface'; // Identity contract and types.
import { diditConfig } from '@shared/providers/didit/configuration'; // Local Didit environment settings.

/**
 * DiditIdentityProvider
 *
 * Concrete implementation of the 'IIdentityProvider' contract using the Didit.me API.
 *
 * HOW IT WORKS:
 * Initializes and manages user verification sessions via Didit's 'Workflow' protocol.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** Completely abstracts Didit's session initialization and workflow logic from the domain layer.
 * 2. **Provider Swappability:** Adhering to the 'IIdentityProvider' interface allows the system to easily pivot to other providers as requirements evolve.
 */
export class DiditIdentityProvider implements IIdentityProvider {
  private readonly context: Context; // Local reference to the execution context for observability.

  /**
   * constructor
   * WHY: Injects context to enable structured, traceable logging of identity interactions.
   */
  constructor(context: Context) {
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
    const config = diditConfig; // WHY: Lazily fetches and validates credentials.

    this.context.logger.debug({ vendorData: maskData(vendorData) }, 'Creating identity verification session with Didit');

    const response = await fetch(`${config.url}/session/`, {
      method: 'POST',
      headers: {
        'x-api-key': config.apiKey, // WHY: Authenticates the request against Didit's system.
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        workflow_id: config.workflowId, // HOW: Specifies the exact verification logic to execute.
        vendor_data: vendorData, // HOW: Injects the user's lookup key for later reference in webhooks.
      }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));

      // WHY: Standardizing errors for better observability and troubleshooting.
      this.context.logger.debug({ error: errorBody }, 'Didit session creation technical failure');
      this.context.logger.error({ status: response.status }, 'Didit session creation failed');

      throw new Error(`Didit API error ${response.status}`);
    }

    // WHY: Using 'unknown' and casting to ensure we handle the external response safely.
    const data = (await response.json()) as {
      session_id: string;
      session_token: string;
      verification_url: string;
      status: string;
    };

    return {
      sessionId: data.session_id,
      sessionToken: data.session_token,
      verificationUrl: data.verification_url,
      status: data.status,
    };
  }
}
