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
   * WHY: Centralizes the acquisition of compliance metadata required for account activation.
   */
  requestKYCData(options: RequestKYCDataOptions): Promise<KYCDataResponse>;

  /**
   * requestTosLink
   * HOW: Generates a temporary, secure URL for the user to sign the provider's Terms of Service.
   * WHY: Required by external banking partners to ensure legal compliance before processing funds.
   */
  requestTosLink(options: RequestTosLinkOptions): Promise<TosLinkResponse>;
}

/**
 * Parameters for requesting KYC data.
 */
export type RequestKYCDataOptions = {
  email: string; // HOW: Validated email string. WHY: Primary contact for the financial account.
  full_name: string; // HOW: Legal name of the user. WHY: Required for AML (Anti-Money Laundering) checks.
  idempotency_key: string; // HOW: UUID generated per request. WHY: Prevents duplicate account creation or charges.
  redirect_uri: string; // HOW: FQDN URL. WHY: Return path for the user after finishing the third-party UI.
};

/**
 * Parameters for requesting a ToS link.
 */
export type RequestTosLinkOptions = {
  idempotency_key: string; // HOW: Random unique string. WHY: Ensures a single ToS link is generated per operation.
};

/**
 * Unified representation of a ToS link response.
 */
export type TosLinkResponse = {
  url: string; // HOW: Authenticated HTTPS URL. WHY: Secure entry point for the user's legal agreement flow.
};

/**
 * Unified representation of a KYC data response.
 * Based on the Bridge API response structure.
 */
export type KYCDataResponse = {
  id: string; // HOW: Provider GUID. WHY: Internal reference for the KYC request.
  full_name: string; // HOW: Canonical user name. WHY: Mirror of submitted data for verification.
  email: string; // HOW: Standard email format. WHY: Mirror of submitted data.
  type: string; // HOW: 'individual' | 'business'. WHY: Defines the legal entity type.
  kyc_link: string; // HOW: HTTPS URL. WHY: Direct endpoint for the verification interface.
  tos_link: string; // HOW: HTTPS URL. WHY: Direct endpoint for the Terms of Service interface.
  kyc_status: string; // HOW: 'pending' | 'active' | 'denied'. WHY: Current lifecycle stage of the verification.
  tos_status: string; // HOW: 'signed' | 'not_signed'. WHY: Current signature state.
  customer_id: string; // HOW: External banking identifier. WHY: Permanent handle for fund processing.
};
