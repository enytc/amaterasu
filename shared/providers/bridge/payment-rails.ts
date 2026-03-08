// Application imports
import { maskData } from '@framework/helpers/mask-data'; // Data masking helper.
import { Context } from '@framework/interfaces/context'; // Application context for dependency injection.
import { IPaymentRailsProvider, KYCDataResponse, RequestKYCDataOptions, RequestTosLinkOptions, TosLinkResponse } from '@shared/adapters/payment-rails/interface'; // Provider interface and types.
import { bridgeConfig } from '@shared/providers/bridge/configuration'; // Local provider configuration.

/**
 * BridgePaymentRailsProvider Class
 *
 * Implements the IPaymentRailsProvider interface using the Bridge API.
 * Handles KYC link generation for individual users.
 */
export class BridgePaymentRailsProvider implements IPaymentRailsProvider {
  /**
   * Application context for configuration access.
   */
  private readonly context: Context;

  /**
   * Initializes the Bridge provider.
   *
   * @param context The application context containing Bridge configuration.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * Requests KYC data from Bridge by creating a KYC link.
   *
   * @param options Parameters for the KYC request (email, full_name, idempotency_key, redirect_uri).
   * @returns The Bridge response mapped to the unified KYCDataResponse type.
   */
  public async requestKYCData(options: RequestKYCDataOptions): Promise<KYCDataResponse> {
    // 1. Extract the Bridge configuration from the context.
    const config = bridgeConfig;

    // 2. Log the intent to request KYC data (without sensitive info).
    this.context.logger.debug({ options: maskData(options) }, 'Requesting KYC data from Bridge');

    // 3. Execute the POST request to the Bridge API.
    const response = await fetch(`${config.url}/kyc_links`, {
      method: 'POST',
      headers: {
        'Api-Key': config.apiKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': options.idempotency_key,
      },
      body: JSON.stringify({
        email: options.email,
        type: 'individual',
        full_name: options.full_name,
        endorsements: config.endorsements,
        redirect_uri: options.redirect_uri,
      }),
    });

    // 4. Check if the request was successful.
    if (!response.ok) {
      // Attempt to parse the error body for better debugging.
      const errorBody = await response.json().catch(() => ({}));
      // Security: Bridge errors might contain PII.
      this.context.logger.debug({ error: errorBody }, 'Bridge KYC technical failure details');
      this.context.logger.error({ status: response.status }, 'Bridge KYC request failed');
      throw new Error(`Bridge API error ${response.status}`);
    }

    // 5. Parse the successful response.
    const data = (await response.json()) as KYCDataResponse;

    // 6. Return the data, ensuring it matches the expected interface.
    return data;
  }

  /**
   * Requests a Terms of Service link from Bridge.
   *
   * @param options Parameters for the ToS link request (idempotency_key).
   * @returns The ToS link response from Bridge.
   */
  public async requestTosLink(options: RequestTosLinkOptions): Promise<TosLinkResponse> {
    // 1. Extract the Bridge configuration from the context.
    const config = bridgeConfig;

    // 2. Log the intent to request ToS link.
    this.context.logger.debug({ options: maskData(options) }, 'Requesting ToS link from Bridge');

    // 3. Execute the POST request to the Bridge API.
    const response = await fetch(`${config.url}/customers/tos_links`, {
      method: 'POST',
      headers: {
        'Api-Key': config.apiKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': options.idempotency_key,
      },
    });

    // 4. Check if the request was successful.
    if (!response.ok) {
      // Attempt to parse the error body for better debugging.
      const errorBody = await response.json().catch(() => ({}));
      // Security: Bridge errors might contain PII.
      this.context.logger.debug({ error: errorBody }, 'Bridge ToS link technical failure details');
      this.context.logger.error({ status: response.status }, 'Bridge ToS link request failed');
      throw new Error(`Bridge API error ${response.status}`);
    }

    // 5. Parse the successful response.
    const result = (await response.json()) as TosLinkResponse;

    // 6. Log the response for debugging purposes.
    this.context.logger.debug({ result }, 'Bridge ToS link response received');

    // 7. Ensure the url property exists.
    if (!result || !result.url) {
      this.context.logger.error('Bridge ToS link response missing "url" property');
      throw new Error('Bridge ToS link response missing "url" property');
    }

    // 8. Return the response object.
    return result;
  }
}
