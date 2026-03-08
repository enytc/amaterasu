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
 * KYCImplementation Class
 *
 * HOW IT WORKS:
 * This class handles the business logic for the KYC domain. It retrieves user data from
 * the database and interacts with the Identity provider to generate KYC sessions.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Data Consistency:** Fetches user details directly from the database to ensure accuracy.
 * 2. **Dependency Injection:** Uses the context to access the database and Identity provider.
 * 3. **Error Handling:** Returns success: false for business/auth failures. External errors bubble up.
 * 4. **Persistence:** Saves the KYC status and session ID in our database for future reference.
 */
export class KYCImplementation extends Implementation<Context> {
  /**
   * Prisma client instance for database access.
   */
  private readonly prisma: PrismaClient;

  /**
   * Initializes the KYC implementation.
   *
   * @param mode The execution mode (GraphQL or Consumer).
   * @param context The application dependency container.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    // 1. Initialize the Prisma client from the database dependency in the context.
    this.prisma = this.context.database!.getClient();
  }

  /**
   * Creates a KYC session for the currently authenticated user.
   *
   * @param params Parameters containing the redirect URI.
   * @returns The KYC session data response from the provider.
   */
  public async createKYCSession(params: Record<string, any>): Promise<CreateKYCSessionResponse> {
    // 1. Validate the input using the Zod schema.
    const validatedParams = (await validateInput(ValidatorMode.GraphQL, createKYCSessionValidation, params)) as CreateKYCSessionInput;

    // 2. Retrieve the current user ID from the context.
    const userId = this.context.currentUser?.id;

    // 3. Validate that a user is authenticated.
    if (!userId) {
      this.context.logger.error('Attempted to create KYC session without an authenticated user');
      return { success: false };
    }

    // 4. Log the operation intent.
    this.context.logger.info({ userId }, 'Processing KYC session creation');

    // 5. Check if there's already a KYC record for the current user to potentially reuse the ToS link.
    const existingKYC = await this.prisma.kYCs.findUnique({
      where: { userId },
      select: { tosLink: true },
    });

    // 6. Delegate the request to the Identity provider (e.g., Didit) to get a fresh session.
    if (!this.context.identityProvider) {
      throw new Error('Identity provider not available in context');
    }

    const response = await this.context.identityProvider.createSession(userId);

    // 7. Request ToS link from the Payment Rails provider (e.g., Bridge) only if we don't have one.
    let tosLink = existingKYC?.tosLink;
    if (!tosLink) {
      this.context.logger.info({ userId }, 'Requesting new ToS link from Bridge');

      // Ensure the payment rails provider is available.
      if (!this.context.paymentRailsProvider) {
        throw new Error('Payment Rails provider not available in context');
      }

      const tosResponse = await this.context.paymentRailsProvider.requestTosLink({
        idempotency_key: validatedParams.idempotencyKey,
      });

      // Validate the response from the provider.
      if (!tosResponse || !tosResponse.url) {
        this.context.logger.error({ userId, tosResponse }, 'Failed to retrieve a valid ToS link from provider');
        throw new Error('Failed to retrieve a valid ToS link from provider');
      }

      tosLink = tosResponse.url;
    }

    // 8. Update or create the KYC record in our database.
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

    // 9. Append or replace the redirect_uri in the tosLink.
    if (tosLink) {
      const url = new URL(tosLink);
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
   * Saves the signed agreement ID for the currently authenticated user.
   *
   * @param params Parameters containing the signed agreement ID.
   * @returns A success response.
   */
  public async saveSignedAgreement(params: Record<string, any>): Promise<SaveSignedAgreementResponse> {
    // 1. Validate the input using the Zod schema.
    const validatedParams = (await validateInput(ValidatorMode.GraphQL, saveSignedAgreementValidation, params)) as SaveSignedAgreementInput;

    // 2. Retrieve the current user ID from the context.
    const userId = this.context.currentUser?.id;

    // 3. Validate that a user is authenticated.
    if (!userId) {
      this.context.logger.error('Attempted to save signed agreement without an authenticated user');
      return { success: false };
    }

    // 4. Update the KYC record in our database with the signed agreement ID.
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
