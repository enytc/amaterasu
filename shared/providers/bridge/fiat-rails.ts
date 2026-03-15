// Application imports
import { maskData } from '@framework/helpers/mask-data'; // Utility to strip PII from logs. WHY: Ensures AML compliance in our internal tracing.
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Provides access to standard logging and environment.
import { IFiatRailsProvider, KYCDataResponse, RequestKYCDataOptions, RequestTosLinkOptions, TosLinkResponse } from '@shared/adapters/fiat-rails/interface'; // Abstract contract and DTOs. WHY: Defines the schema for our integration.
import { bridgeConfig } from '@shared/providers/bridge/configuration'; // Local configuration. WHY: Provides validated API credentials.

/**
 * BridgeFiatRailsProvider
 *
 * Concrete implementation of the 'IFiatRailsProvider' contract using the Bridge.xyz API.
 *
 * HOW IT WORKS:
 * Communicates with Bridge via REST (HTTP/JSON) to manage user KYC onboarding links and Terms of Service (ToS) acceptance.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** Completely hides Bridge-specific API details (URLs, Headers, Endorsements) from the domain consumers.
 * 2. **Resilience:** Implements robust error mapping and technical failure logging for observability.
 */
export class BridgeFiatRailsProvider implements IFiatRailsProvider {
  private readonly context: Context; // Ref to the global context. WHY: Essential for traceable background operations.

  /**
   * constructor
   * WHY: Injects the context to enable structured logging of Bridge interactions.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * requestKYCData
   *
   * Initializes a KYC onboarding flow for an individual user.
   *
   * HOW IT WORKS:
   * 1. Fetches lazy-loaded credentials from 'bridgeConfig'.
   * 2. Issues a POST request to '/kyc_links' with user metadata and idempotency guards.
   * 3. Maps the response to the standardized 'KYCDataResponse' structure.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Idempotency:** 'Idempotency-Key' prevents duplicate link generation on retry, strictly required by financial APIs.
   * 2. **Security:** Masks user PII (names, emails) in DEBUG logs to maintain compliance while allowing tracing.
   */
  public async requestKYCData(options: RequestKYCDataOptions): Promise<KYCDataResponse> {
    // HOW: Retrieve the scoped provider configuration from the execution context.
    // WHY: Centralizes provider-specific settings like URLs and permission endorsements.
    const config = this.context.config.providers.bridge;

    // HOW: Log the request parameters after stripping sensitive PII from the trace.
    this.context.logger.debug({ options: maskData(options) }, 'Requesting KYC data from Bridge');

    // HOW: Perform an asynchronous POST request to the vendor's 'kyc_links' endpoint.
    const response = await fetch(`${config.url}/kyc_links`, {
      method: 'POST', // WHY IT WAS IMPLEMENTED THIS WAY: Financial link creation requires state mutation.
      headers: {
        'Api-Key': bridgeConfig.apiKey, // WHY: Authenticates our platform with Bridge.
        'Content-Type': 'application/json', // WHY: Mandatory for JSON-based REST APIs.
        'Idempotency-Key': options.idempotency_key, // WHY: Prevents double-processing on network retries.
      },
      body: JSON.stringify({
        email: options.email, // HOW: Plaintext email. WHY: Primary identity handle for Bridge.
        type: 'individual', // HOW: Hardcoded 'individual'. WHY: We currently only support individual account types.
        full_name: options.full_name, // HOW: Legal name. WHY: Required for the KYC verification flow.
        endorsements: config.endorsements, // HOW: Specific permissions. WHY: Required to access Bridge financial features.
        redirect_uri: options.redirect_uri, // HOW: Callback URL. WHY: Instructs Bridge where to return the user.
      }),
    });

    // HOW: Check the response status against the 'ok' boolean (2xx range).
    if (!response.ok) {
      // HOW: Attempt to parse the error body if one exists.
      const errorBody = await response.json().catch(() => ({}));

      // WHY: We log technical details for developers but throw a generic message for security.
      // HOW: Output the raw error payload to the debug log for troubleshooting.
      this.context.logger.debug({ error: errorBody }, 'Bridge KYC technical failure details');
      // HOW: Log an error status to the primary system logger.
      this.context.logger.error({ status: response.status }, 'Bridge KYC request failed');

      // WHY: Throwing an explicit error prevents the system from processing an undefined state.
      throw new Error(`Bridge API error ${response.status}`);
    }

    // HOW: Cast the successful JSON response to our standardized response type.
    const data = (await response.json()) as KYCDataResponse;
    // WHY: Returns the data to the caller for further domain processing.
    return data;
  }

  /**
   * requestTosLink
   *
   * Generates a unique link for the user to accept Bridge's legal Terms of Service.
   *
   * HOW IT WORKS:
   * Issues a POST to '/customers/tos_links' using the cached 'apiKey'.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Separation of Concerns:** ToS acceptance is a distinct step in the Bridge onboarding protocol
   * that must be handled separately from identity verification.
   */
  public async requestTosLink(options: RequestTosLinkOptions): Promise<TosLinkResponse> {
    // HOW: Ensure configuration is available.
    // WHY: Use the provider-scoped configuration from the application context.
    const config = this.context.config.providers.bridge;

    // HOW: Trace the request with PII masking.
    this.context.logger.debug({ options: maskData(options) }, 'Requesting ToS link from Bridge');

    // HOW: Execute the request to the ToS link generation endpoint.
    const response = await fetch(`${config.url}/customers/tos_links`, {
      method: 'POST', // WHY: State mutation required.
      headers: {
        'Api-Key': bridgeConfig.apiKey, // WHY: Authorized caller verification.
        'Content-Type': 'application/json', // WHY: Standard protocol.
        'Idempotency-Key': options.idempotency_key, // WHY: Guard against duplicate agreements.
      },
    });

    // HOW: Handle non-2xx response codes.
    if (!response.ok) {
      // HOW: Capture error body for debugging.
      const errorBody = await response.json().catch(() => ({}));
      // HOW: Log the specific technical failure to the debug stream.
      this.context.logger.debug({ error: errorBody }, 'Bridge ToS link technical failure details');
      // HOW: Log a summary error to the execution trail.
      this.context.logger.error({ status: response.status }, 'Bridge ToS link request failed');
      // WHY: Stop execution on failure.
      throw new Error(`Bridge API error ${response.status}`);
    }

    // HOW: Unpack the response payload.
    const result = (await response.json()) as TosLinkResponse;

    // HOW: Perform a defensive property check on the expected 'url' key.
    if (!result || !result.url) {
      // WHY: Defensive check to ensure the external vendor didn't return a malformed success response.
      this.context.logger.error('Bridge ToS link response missing "url" property');
      // WHY: Prevents returning a null URL to the client.
      throw new Error('Bridge ToS link response missing "url" property');
    }

    // WHY: Returns the secure legal signing URL.
    return result;
  }
}
