/**
 * IIdentityProvider
 *
 * Abstract contract for third-party identity verification services.
 *
 * WHY:
 * 1. **Vendor Agility:** Decouples the business logic from specific KYC providers (e.g., Didit, SumSub).
 * 2. **Consistency:** Ensures all identity integrations return a standardized session response.
 */
export interface IIdentityProvider {
  /**
   * createSession
   * HOW: Orchestrates the initialization of a verification flow with the upstream provider.
   * WHY: Returns standardized session details to allow the frontend to coordinate the KYC UI independently.
   */
  createSession(vendorData: string): Promise<IdentitySessionResponse>;
}

/**
 * IdentitySessionResponse
 * WHY: Standardized DTO for passing verification session details to the frontend or other services.
 */
export type IdentitySessionResponse = {
  sessionId: string; // HOW: GUID/UUID string. WHY: The provider's internal session identifier for tracking.
  sessionToken: string; // HOW: JWT or proprietary string. WHY: Temporary token for client-side SDK initialization.
  verificationUrl: string; // HOW: HTTPS link. WHY: Direct link for the user to complete the KYC process.
  status: string; // HOW: Enum-like string. WHY: Initial status of the verification (e.g., 'created').
};
