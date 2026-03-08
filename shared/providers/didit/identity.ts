// Application imports
import { maskData } from '@framework/helpers/mask-data';
import { Context } from '@framework/interfaces/context';
import { IIdentityProvider, IdentitySessionResponse } from '@shared/adapters/identity/interface';
import { diditConfig } from '@shared/providers/didit/configuration';

/**
 * DiditIdentityProvider Class
 *
 * Implements the IIdentityProvider interface using the Didit Identity API.
 * Handles identity verification session creation.
 */
export class DiditIdentityProvider implements IIdentityProvider {
  /**
   * Application context for configuration access.
   */
  private readonly context: Context;

  /**
   * Initializes the Didit provider.
   *
   * @param context The application context containing Didit configuration.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * Creates a new identity verification session.
   *
   * @param vendorData Typically the internal user ID.
   * @returns A promise resolving to the IdentitySessionResponse.
   */
  public async createSession(vendorData: string): Promise<IdentitySessionResponse> {
    const config = diditConfig;

    this.context.logger.debug({ vendorData: maskData(vendorData) }, 'Creating identity verification session with Didit');

    const response = await fetch(`${config.url}/session/`, {
      method: 'POST',
      headers: {
        'x-api-key': config.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        workflow_id: config.workflowId,
        vendor_data: vendorData,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      // Security: Didit errorBody might contain traces of tokens or PII.
      this.context.logger.debug({ error: errorBody }, 'Didit session creation technical failure');
      this.context.logger.error({ status: response.status }, 'Didit session creation failed');
      throw new Error(`Didit API error ${response.status}`);
    }

    const data = (await response.json()) as any;

    return {
      sessionId: data.session_id,
      sessionToken: data.session_token,
      verificationUrl: data.verification_url,
      status: data.status,
    };
  }
}
