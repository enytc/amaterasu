/**
 * IPaymentRailsProvider
 *
 * Abstract contract for managing KYC/Onboarding lifecycles within payment ecosystems.
 *
 * WHY:
 * 1. **Compliance Agility:** Allows switching between banking/KYC providers (e.g., Bridge) without modifying business domains.
 * 2. **Type Safety:** Ensures all payment-related onboarding flows handle IDs and URLs consistently.
 */
export interface IPaymentRailsProvider {
  /**
   * requestKYCData
   * HOW: Submits a verification request to the provider and retrieves the current onboarding state.
   */
  requestKYCData(options: RequestKYCDataOptions): Promise<KYCDataResponse>;

  /**
   * requestTosLink
   * HOW: Generates a temporary, secure URL for the user to sign the provider's Terms of Service.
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
