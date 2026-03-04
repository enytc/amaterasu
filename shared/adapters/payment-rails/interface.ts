/**
 * IPaymentRailsProvider Interface
 *
 * Defines the contract for KYC (Know Your Customer) data management within the Payment Rails ecosystem.
 * This abstraction allows the system to support multiple providers (e.g., Bridge, Sumsub, Onfido).
 */
export interface IPaymentRailsProvider {
  /**
   * Requests KYC data for a user.
   *
   * @param options Parameters for the KYC request.
   * @returns A promise resolving to the KYC data response.
   */
  requestKYCData(options: RequestKYCDataOptions): Promise<KYCDataResponse>;

  /**
   * Requests a Terms of Service link from the provider.
   *
   * @param options Parameters for the ToS link request.
   * @returns A promise resolving to the ToS link response.
   */
  requestTosLink(options: RequestTosLinkOptions): Promise<TosLinkResponse>;
}

/**
 * Parameters for requesting KYC data.
 */
export type RequestKYCDataOptions = {
  /**
   * The email address of the individual.
   */
  email: string;

  /**
   * The full name of the individual.
   */
  full_name: string;

  /**
   * Unique idempotency key to prevent duplicate requests.
   */
  idempotency_key: string;

  /**
   * The URL to redirect the user after the KYC process is completed.
   */
  redirect_uri: string;
};

/**
 * Parameters for requesting a ToS link.
 */
export type RequestTosLinkOptions = {
  /**
   * Unique idempotency key to prevent duplicate requests.
   */
  idempotency_key: string;
};

/**
 * Unified representation of a ToS link response.
 */
export type TosLinkResponse = {
  /**
   * The URL for the user to accept the Terms of Service.
   */
  url: string;
};

/**
 * Unified representation of a KYC data response.
 * Based on the Bridge API response structure.
 */
export type KYCDataResponse = {
  /**
   * The unique identifier assigned by the provider.
   */
  id: string;

  /**
   * The full name of the individual.
   */
  full_name: string;

  /**
   * The email address of the individual.
   */
  email: string;

  /**
   * The type of account (e.g., individual).
   */
  type: string;

  /**
   * The URL for the user to complete the KYC process.
   */
  kyc_link: string;

  /**
   * The URL for the user to accept the Terms of Service.
   */
  tos_link: string;

  /**
   * The current status of the KYC process.
   */
  kyc_status: string;

  /**
   * The current status of the ToS acceptance.
   */
  tos_status: string;

  /**
   * The unique customer identifier assigned by Bridge.
   */
  customer_id: string;
};
