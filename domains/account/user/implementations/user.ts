// Application imports
import { CompleteOnboardingInput, completeOnboardingValidation } from '@domains/account/user/validations/complete-onboarding'; // Onboarding payload validation.
import { DisplayNameValidation } from '@domains/account/user/validations/display-name'; // User profile display name validation.
import { LoginOrSingupValidation } from '@domains/account/user/validations/login-or-signup'; // Auth flow validation.
import { UpdateUserDataValidation } from '@domains/account/user/validations/update-user-data'; // Profile update validation.
import { validateInput, ValidatorMode } from '@framework/dependencies/validator'; // WHY: Centralized validation engine to ensure data integrity.
import { getJWTMetadata, signJWS } from '@framework/helpers/jws'; // WHY: Security: Handles cryptographic token issuance and metadata extraction.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Security: Prevents PII leaks in logs.
import type { Context } from '@framework/interfaces/context'; // Type for the universal dependency container.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Base classes for domain logic encapsulation.
import { Country, Currency, DocumentType, Locale, Platform, PrismaClient, Users } from '@prisma/client'; // WHY: Database types for strict relational integrity.
import { AppleAuthMode, verifyAppleIdentityToken } from '@shared/helpers/apple-auth'; // WHY: Security: Verified Apple ID integration.
import { parseBirthDate } from '@shared/helpers/date'; // WHY: I18n: Handles varying date formats across locales.
import { cleanDocument } from '@shared/helpers/document'; // WHY: Sanitization: Standardizes document numbers (removes symbols/spaces).
import { DateTime } from 'luxon'; // WHY: Industry-standard immutable date-time manipulation.

//
//
// LoginOrSignup types
//
//

export type LoginOrSignupRequest = {
  fullName: string;
  email: string;
  locale: Locale;
  authProviderUserId: string;
  identityToken: string;
};

export type LoginOrSignupResponse = {
  token: string;
};

//
//
// Logout types
//
//

export type LogoutResponse = {
  success: boolean;
};

//
//
// UpdateDisplayName types
//
//

export type UpdateDisplayNameRequest = {
  displayName: string;
};

export type UpdateDisplayNameResponse = {
  success: boolean;
};

//
//
// UpdateUserData types
//
//

export type UpdateUserDataRequest = {
  fullName: string;
  displayName?: string | null;
  documentNumber: string;
  documentType: DocumentType;
  dateOfBirth: string;
  country: Country;
  currency: Currency;
  locale: Locale;
};

export type UpdateUserDataResponse = {
  success: boolean;
};

//
//
// CompleteOnboarding types
//
//

export type CompleteOnboardingRequest = CompleteOnboardingInput;

export type CompleteOnboardingResponse = {
  success: boolean;
};

/**
 * UserImplementation
 *
 * Primary handler for identity related operations within the Amaterasu ecosystem.
 *
 * HOW IT WORKS:
 * Extends the base 'Implementation' to access system context and standardizes logic for
 * authentication, profile management, and session lifecycle.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Centralized Identity:** Consolidating auth logic (Apple, JWS) ensure security policies are applied consistently.
 * **Modular State:** Uses the request-scoped context to identify the 'currentUser', making it cloud-native and stateless.
 */
export class UserImplementation extends Implementation<Context> {
  private prisma: PrismaClient; // WHY: Typed database client for safe relational operations.

  /**
   * constructor
   * HOW: Injects the context and initializes the database client.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  /**
   * getCurrentUser
   *
   * Retrieves the full user record for the currently authenticated session.
   *
   * HOW IT WORKS:
   * 1. Extracts 'userId' from the security context.
   * 2. Performs a primary-key lookup in the 'users' table.
   *
   * WHY: Essential for populating UI state and verifying account status during API calls.
   */
  async getCurrentUser(): Promise<Users | null> {
    const id = this.context.currentUser?.id;

    if (!id) {
      // WHY: Soft failure if the endpoint is public but requested without a token.
      return null;
    }

    return this.prisma.users.findUnique({
      where: {
        id,
      },
    });
  }

  /**
   * updateUserData
   *
   * Updates core user profile attributes with strict validation.
   *
   * HOW IT WORKS:
   * 1. Validates the incoming payload against 'UpdateUserDataValidation'.
   * 2. Normalizes the document number and birth date formatting.
   * 3. Persists the changes to the 'users' table using the unique ID from context.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Data Sanitization:** Cleans document numbers to avoid formatting mismatches between providers.
   * **I18n Awareness:** Birth date parsing is localized to ensure correct date interpretation for global users.
   */
  async updateUserData(params: UpdateUserDataRequest): Promise<UpdateUserDataResponse> {
    const id = this.context.currentUser?.id;
    if (!id) {
      this.context.logger.error('Attempted to update user data without an authenticated session');
      throw new Error('User not found in context');
    }

    this.context.logger.info({ userId: id }, 'Initiating user profile data update...');
    this.context.logger.debug({ params: maskData(params) }, 'Raw update user data parameters received');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, UpdateUserDataValidation, params)) as UpdateUserDataRequest;

    // HOW: Standardizes birth date to a JS Date object for Prisma.
    const dateOfBirth = parseBirthDate(validatedParams.dateOfBirth, validatedParams.locale as Locale).toJSDate();

    this.context.logger.info({ userId: id }, 'Executing database update for user profile...');

    await this.prisma.users.update({
      where: {
        id,
      },
      data: {
        fullName: validatedParams.fullName,
        displayName: validatedParams.displayName,
        // HOW: Removes spaces/dots/dashes to ensure uniform document storage.
        documentNumber: cleanDocument(validatedParams.documentNumber),
        documentType: validatedParams.documentType as DocumentType,
        country: validatedParams.country as Country,
        currency: validatedParams.currency as Currency,
        locale: validatedParams.locale as Locale,
        dateOfBirth,
      },
    });

    this.context.logger.info({ userId: id }, 'User profile data successfully updated in database');

    return {
      success: true,
    };
  }

  /**
   * completeOnboarding
   *
   * Executes the holistic transition of a new user into an active, onboarded state.
   *
   * HOW IT WORKS:
   * 1. Validates the multi-part payload (Profile, Device, Location, Identity).
   * 2. Wraps all operations in a database transaction ($transaction).
   * 3. Sequentially updates the user record, registers the hardware device, persists the home address,
   *    and records the signed legal agreements.
   * 4. Sets 'isOnboarded' to true upon successful completion.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Atomicity:** Onboarding is a complex state machine. Using a transaction ensures that the user doesn't
   * end up in a "partial" state (e.g., identity verified but address missing) which would block financial operations.
   * **Workflow Orchestration:** Replicates logic from other domains (KYC, Device) to provide a single, unified entry point for the UX.
   */
  async completeOnboarding(params: CompleteOnboardingRequest): Promise<CompleteOnboardingResponse> {
    const id = this.context.currentUser?.id;

    if (!id) {
      // WHY: Safety fallback: onboarding requires a tentative user record created during signup.
      this.context.logger.error('Attempted to complete onboarding without an authenticated session');
      throw new Error('User authentication is required for onboarding');
    }

    this.context.logger.info({ userId: id }, 'Initiating complete onboarding process...');
    this.context.logger.debug({ params: maskData(params) }, 'Raw complete onboarding parameters received');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, completeOnboardingValidation, params)) as CompleteOnboardingRequest;

    this.context.logger.info({ userId: id }, 'Onboarding parameters successfully validated, executing multi-domain transaction...');

    // WHY: Holistic rollback on any failure prevents data corruption in our relational model.
    await this.prisma.$transaction(async (tx) => {
      // 1. Update User Profile
      // HOW: Normalizes demographics and sets the operational flag 'isOnboarded'.
      const dateOfBirth = parseBirthDate(validatedParams.profile.dateOfBirth, validatedParams.profile.locale as Locale).toJSDate();

      await tx.users.update({
        where: { id },
        data: {
          fullName: validatedParams.profile.fullName,
          displayName: validatedParams.profile.displayName,
          documentNumber: cleanDocument(validatedParams.profile.documentNumber),
          documentType: validatedParams.profile.documentType as DocumentType,
          country: validatedParams.profile.country as Country,
          currency: validatedParams.profile.currency as Currency,
          locale: validatedParams.profile.locale as Locale,
          dateOfBirth,
          isOnboarded: true,
        },
      });

      // 2. Register Device
      // HOW: Links the user's current hardware for MFA and secure messaging.
      await tx.devices.upsert({
        where: {
          deviceId_userId: {
            deviceId: validatedParams.device.deviceId,
            userId: id,
          },
        },
        update: {},
        create: {
          userId: id,
          deviceId: validatedParams.device.deviceId,
          deviceModel: validatedParams.device.deviceModel,
          deviceOSVersion: validatedParams.device.deviceOSVersion,
          platform: validatedParams.device.platform as Platform,
          pushToken: validatedParams.device.pushToken,
          location: validatedParams.location.location,
        },
      });

      // 3. Create or Update Address
      // WHY: Required for regulatory compliance (AML/KYC) and geographic risk assessment.
      await tx.addresses.upsert({
        where: { userId: id },
        update: {},
        create: {
          userId: id,
          city: validatedParams.location.city,
          region: validatedParams.location.region,
          postalCode: validatedParams.location.postalCode,
          street: validatedParams.location.street,
          streetNumber: validatedParams.location.streetNumber,
          location: validatedParams.location.location,
          timezone: validatedParams.location.timezone,
          isoCountryCode: validatedParams.location.isoCountryCode,
          country: validatedParams.location.country,
        },
      });

      // 4. Save Signed Agreement
      // WHY: Compliance requirement to store proof of acceptance of Terms of Service.
      await tx.kYCs.update({
        where: { userId: id },
        data: {
          signedAgreementId: validatedParams.identity.signedAgreementId,
        },
      });
    });

    this.context.logger.info({ userId: id }, 'User onboarding process completely finalized and committed to database');

    return {
      success: true,
    };
  }

  async updateDisplayName(params: UpdateDisplayNameRequest): Promise<UpdateDisplayNameResponse> {
    const id = this.context.currentUser?.id;

    if (!id) {
      this.context.logger.error('Attempted to update display name without an authenticated session');
      throw new Error('User identifier is missing for display name update');
    }

    this.context.logger.info({ userId: id }, 'Initiating user display name update...');
    this.context.logger.debug({ params: maskData(params) }, 'Raw update display name parameters received');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, DisplayNameValidation, params)) as UpdateDisplayNameRequest;

    this.context.logger.info({ userId: id }, 'Display name parameters validated, executing database update...');

    await this.prisma.users.update({
      where: {
        id,
      },
      data: {
        displayName: validatedParams.displayName,
      },
    });

    this.context.logger.info({ userId: id }, 'User display name successfully updated in database');

    return {
      success: true,
    };
  }

  /**
   * loginOrsignup
   *
   * Unified entry point for user authentication via third-party providers.
   *
   * HOW IT WORKS:
   * 1. Validates input schema.
   * 2. Verifies the Apple identity token cryptographically.
   * 3. Upserts the user record in the database based on the 'authProviderUserId'.
   * 4. Issues a signed JWS token containing the user identity and roles.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Secure External Auth:** Outsourcing core password management to Apple (ID Token) reduces our attack surface.
   * **Atomic Upsert:** Prevents race conditions during simultaneous logins and simplifies the signup/login UX.
   */
  async loginOrsignup(params: LoginOrSignupRequest): Promise<LoginOrSignupResponse> {
    this.context.logger.info('Initiating unified login/signup flow via Apple Auth...');
    this.context.logger.debug({ params: maskData(params) }, 'Raw login/signup parameters received');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, LoginOrSingupValidation, params)) as LoginOrSignupRequest;

    this.context.logger.info({ authProviderUserId: validatedParams.authProviderUserId }, 'Parameters validated, initiating cryptographic Apple token verification...');

    // WHY: Cryptographic proof of identity from the hardware provider.
    await verifyAppleIdentityToken(AppleAuthMode.GraphQL, validatedParams.identityToken, this.context.config.providers.appStore.bundleId, this.context.logger);

    this.context.logger.info({ authProviderUserId: validatedParams.authProviderUserId }, 'Apple identity token successfully verified. Syncing user record with database...');

    // HOW: Standardizes user creation/retrieval for a seamless 'start' experience.
    const user = await this.prisma.users.upsert({
      where: { authProviderUserId: validatedParams.authProviderUserId },
      update: {
        email: validatedParams.email,
        fullName: validatedParams.fullName,
        locale: validatedParams.locale,
      },
      create: {
        authProviderUserId: validatedParams.authProviderUserId,
        email: validatedParams.email,
        fullName: validatedParams.fullName,
        locale: validatedParams.locale,
      },
    });

    this.context.logger.info({ userId: user.id }, 'User record synced successfully, generating stateless JWS token...');

    // HOW: Encapsulates the user's authority for subsequent stateless requests.
    const token = await signJWS({
      sub: user.id,
      role: user.role,
    });

    this.context.logger.info({ userId: user.id }, 'JWS token generated successfully. Login/Signup flow complete.');

    return {
      token,
    };
  }

  /**
   * logout
   *
   * Terminates the user's session by blacklisting their active token.
   *
   * HOW IT WORKS:
   * 1. Extracts the JWS from context.
   * 2. Retrieves the unique 'jti' (JWT ID) and expiration from the token.
   * 3. Stores the 'jti' in the Redis-based memory database until its natural expiry.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Stateful Revocation:** JWS is natively stateless. To support immediate logout, we must track revoked IDs.
   * **Memory Efficiency:** Using TTLs in Redis ensures the blacklist doesn't grow indefinitely.
   */
  async logout(): Promise<LogoutResponse> {
    const id = this.context.currentUser?.id;
    this.context.logger.info({ userId: id }, 'Initiating user logout and session revocation...');

    const token = this.context.currentUser?.token;

    if (token) {
      this.context.logger.debug({ userId: id }, 'Active token found in context, decoding metadata to extract JTI...');

      const metadata = getJWTMetadata(token);

      // WHY: Only tokens with a unique identifier and expiry can be blacklisted.
      if (metadata?.jti && metadata?.exp) {
        const exists = await this.context.memoryDatabase!.exists(metadata.jti);

        if (!exists) {
          this.context.logger.info({ userId: id, jti: metadata.jti }, 'Token JTI is not blacklisted yet, computing expiration and storing in Redis...');
          const now = DateTime.now().toUnixInteger();
          const expirationInSeconds = metadata.exp - now;

          // HOW: Sets a hardware-backed lock in Redis to invalidate the token ecosytem-wide.
          await this.context.memoryDatabase!.createHashSet(metadata.jti, { user: id || '' }, expirationInSeconds);
          this.context.logger.info({ userId: id, jti: metadata.jti }, 'Token successfully blacklisted in Redis. Session fully revoked.');
        } else {
          this.context.logger.warn({ userId: id, jti: metadata.jti }, 'Token JTI is already blacklisted in Redis.');
        }
      } else {
        this.context.logger.warn({ userId: id }, 'Could not extract JTI or expiration from active token, skipping blacklist.');
      }
    } else {
      this.context.logger.info('No active token found in context during logout, proceeding with stateless logout completion.');
    }

    return {
      success: true,
    };
  }
}
