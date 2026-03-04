export interface IIdentityProvider {
  createSession(vendorData: string): Promise<IdentitySessionResponse>;
}

export type IdentitySessionResponse = {
  sessionId: string;
  sessionToken: string;
  verificationUrl: string;
  status: string;
};
