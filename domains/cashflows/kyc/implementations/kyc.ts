// Application imports
import { CreateKYCSessionInput, createKYCSessionValidation, SaveSignedAgreementInput, saveSignedAgreementValidation } from '@domains/cashflows/kyc/validations/kyc'; // Input validation schemas.
import { validateInput, ValidatorMode } from '@framework/dependencies/validator'; // Input validation utility.
import { maskData } from '@framework/helpers/mask-data';
import type { Context } from '@framework/interfaces/context'; // Application context interface.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base implementation class and modes.
import { KYCStatus, PrismaClient } from '@prisma/client'; // Prisma client and generated types.

/**
 * CreateKYCSessionResponse
 *
 * Defines the structure of the response for a KYC session creation.
 */
export type CreateKYCSessionResponse = {
  /**
   * Indicates if the operation was successful.
   */
  success: boolean;

  /**
   * The unique identifier for the KYC session.
   */
  sessionId?: string;

  /**
   * The token for the user to complete the KYC process.
   */
  sessionToken?: string;

  /**
   * The URL for the user to accept the Terms of Service.
   */
  tosLink?: string;

  /**
   * The current status of the KYC process.
   */
  kycStatus?: KYCStatus;
};

/**
 * SaveSignedAgreementResponse
 *
 * Defines the structure of the response for a save signed agreement request.
 */
export type SaveSignedAgreementResponse = {
  /**
   * Indicates if the operation was successful.
   */
  success: boolean;
};

/**
 * KYCImplementation
 *
 * Orchestrates the intricate dance between multiple external providers to establish a user's verified identity.
 *
 * HOW IT WORKS:
 * 1. Synchronizes state between the local database and the Identity provider.
 * 2. Manages the dual-onboarding requirement (Identity Verification + Terms of Service Acceptance).
 * 3. Handles idempotent requests to payment providers to ensure stable link generation.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Defense in Depth:** Using multiple providers (Identity + Payment Rails) fulfills complex regulatory requirements.
 * **Fail-Safe Persistence:** Always records the 'sessionId' and 'tosLink' locally to allow the user to resume interrupted flows.
 */
export class KYCImplementation extends Implementation<Context> {
  private readonly prisma: PrismaClient;

  /**
   * constructor
   * HOW: Injects the context and extracts the database client for operational persistence.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  /**
   * createKYCSession
   *
   * Initiates the verification workflow for the user.
   *
   * HOW IT WORKS:
   * 1. Validates input (redirect uris) and current user identity.
   * 2. Checks local records for an existing 'tosLink' to avoid redundant provider calls.
   * 3. Calls the Identity provider to generate a secure enrollment session.
   * 4. If no ToS link exists, calls the Payment provider to generate a legal signing session.
   * 5. Performs an atomic 'upsert' to record the provider session IDs.
   * 6. Dynamically injects the 'redirect_uri' into the ToS link to guide the user back to the app.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Provider Abstraction:** Hides the complexity of different provider APIs behind a single domain call.
   * **Stateful Resume:** By saving the session state, we ensure that if a user drops off, we can retrieve their progress.
   */
  public async createKYCSession(params: Record<string, any>): Promise<CreateKYCSessionResponse> {
    const validatedParams = (await validateInput(ValidatorMode.GraphQL, createKYCSessionValidation, params)) as CreateKYCSessionInput;

    const userId = this.context.currentUser?.id;

    if (!userId) {
      // WHY: KYC is inherently tied to a specific physical user.
      this.context.logger.error('Attempted to create KYC session without an authenticated user');
      return { success: false };
    }

    this.context.logger.info({ userId }, 'Processing KYC session creation');

    // 1. Check for existing progress.
    const existingKYC = await this.prisma.kYCs.findUnique({
      where: { userId },
      select: { tosLink: true },
    });

    // 2. Identity Session Generation.
    if (!this.context.identityProvider) {
      // WHY: Throw error as this is a configuration failure that requires dev/ops attention.
      throw new Error('Identity provider not available in context');
    }

    const response = await this.context.identityProvider.createSession(userId);

    // 3. ToS Navigation Generation.
    let tosLink = existingKYC?.tosLink;
    if (!tosLink) {
      this.context.logger.info({ userId }, 'Requesting new ToS link from Bridge');

      if (!this.context.paymentRailsProvider) {
        throw new Error('Payment Rails provider not available in context');
      }

      // HOW: Passes an idempotency key to prevent accidental duplicate customer records at the payment rails provider.
      const tosResponse = await this.context.paymentRailsProvider.requestTosLink({
        idempotency_key: validatedParams.idempotencyKey,
      });

      if (!tosResponse || !tosResponse.url) {
        this.context.logger.error({ userId, tosResponse }, 'Failed to retrieve a valid ToS link from provider');
        throw new Error('Failed to retrieve a valid ToS link from provider');
      }

      tosLink = tosResponse.url;
    }

    // 4. Persistence.
    // WHY: We MUST track 'sessionId' locally to verify incoming webhooks later.
    await this.prisma.kYCs.upsert({
      where: { userId },
      create: {
        userId,
        sessionId: response.sessionId,
        kycStatus: KYCStatus.NOT_STARTED,
        tosLink,
      },
      update: {
        sessionId: response.sessionId,
        tosLink,
      },
    });

    // 5. URL Normalization.
    if (tosLink) {
      const url = new URL(tosLink);
      // HOW: Adds a callback parameter to the provider URL to ensure the user returns to the correct mobile screen.
      url.searchParams.set('redirect_uri', validatedParams.redirectUri);
      tosLink = url.toString();
    }

    this.context.logger.info({ userId }, 'KYC session successfully created and record updated');
    this.context.logger.debug({ userId, sessionId: response.sessionId, sessionToken: maskData(response.sessionToken) }, 'Detailed KYC record update info');

    return {
      success: true,
      sessionId: response.sessionId,
      sessionToken: response.sessionToken,
      tosLink: tosLink ?? undefined,
      kycStatus: KYCStatus.NOT_STARTED,
    };
  }

  /**
   * saveSignedAgreement
   *
   * Persists the legal acceptance identifier provided by the payment rails provider.
   *
   * HOW IT WORKS:
   * 1. Validates the 'signedAgreementId' length/format.
   * 2. Updates the 'kYCs' record for the authenticated user ID.
   *
   * WHY: Proof of agreement is a hard blocker for moving funds; this persistence is critical for audit trials.
   */
  public async saveSignedAgreement(params: Record<string, any>): Promise<SaveSignedAgreementResponse> {
    const validatedParams = (await validateInput(ValidatorMode.GraphQL, saveSignedAgreementValidation, params)) as SaveSignedAgreementInput;

    const userId = this.context.currentUser?.id;

    if (!userId) {
      this.context.logger.error('Attempted to save signed agreement without an authenticated user');
      return { success: false };
    }

    // HOW: Standard Prisma update to the core KYC state.
    await this.prisma.kYCs.update({
      where: { userId },
      data: {
        signedAgreementId: validatedParams.signedAgreementId,
      },
    });

    this.context.logger.info({ userId }, 'Signed agreement ID successfully saved');
    this.context.logger.debug({ userId, signedAgreementId: maskData(validatedParams.signedAgreementId) }, 'Detailed signed agreement save info');

    return {
      success: true,
    };
  }
}
