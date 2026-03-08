import { CompleteOnboardingInput, completeOnboardingValidation } from '@domains/account/user/validations/complete-onboarding';
import { DisplayNameValidation } from '@domains/account/user/validations/display-name';
import { LoginOrSingupValidation } from '@domains/account/user/validations/login-or-signup';
import { UpdateUserDataValidation } from '@domains/account/user/validations/update-user-data';
import { validateInput, ValidatorMode } from '@framework/dependencies/validator';
import { getJWTMetadata, signJWS } from '@framework/helpers/jws';
import { maskData } from '@framework/helpers/mask-data';
import type { Context } from '@framework/interfaces/context';
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation';
import { Country, Currency, DocumentType, Locale, Platform, PrismaClient, Users } from '@prisma/client';
import { AppleAuthMode, verifyAppleIdentityToken } from '@shared/helpers/apple-auth';
import { parseBirthDate } from '@shared/helpers/date';
import { cleanDocument } from '@shared/helpers/document';
import { DateTime } from 'luxon';

//
//
// LoginOrSignup types
//
//

export type LoginOrSignupRequest = {
  fullName: string;
  email: string;
  locale: Locale;
  providerUserId: string;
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

export class UserImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  async getCurrentUser(): Promise<Users | null> {
    const id = this.context.currentUser?.id;

    if (!id) {
      return null;
    }

    return this.prisma.users.findUnique({
      where: {
        id,
      },
    });
  }

  async updateUserData(params: UpdateUserDataRequest): Promise<UpdateUserDataResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'Updating user data parameters');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, UpdateUserDataValidation, params)) as UpdateUserDataRequest;

    this.context.logger.debug('Params validated, ready to update user data');

    const id = this.context.currentUser?.id;

    if (!id) {
      throw new Error('User not found in context');
    }

    const dateOfBirth = parseBirthDate(validatedParams.dateOfBirth, validatedParams.locale as Locale).toJSDate();

    await this.prisma.users.update({
      where: {
        id,
      },
      data: {
        fullName: validatedParams.fullName,
        displayName: validatedParams.displayName,
        documentNumber: cleanDocument(validatedParams.documentNumber),
        documentType: validatedParams.documentType as DocumentType,
        country: validatedParams.country as Country,
        currency: validatedParams.currency as Currency,
        locale: validatedParams.locale as Locale,
        dateOfBirth,
      },
    });

    return {
      success: true,
    };
  }

  async completeOnboarding(params: CompleteOnboardingRequest): Promise<CompleteOnboardingResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'complete onboarding method executed');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, completeOnboardingValidation, params)) as CompleteOnboardingRequest;

    this.context.logger.debug('Params validated, ready to complete onboarding');

    const id = this.context.currentUser?.id;

    if (!id) {
      this.context.logger.error('Attempted to complete onboarding without an authenticated user');
      throw new Error('User authentication is required for onboarding');
    }

    // WHY: We use a transaction to ensure all onboarding steps are completed atomically.
    // If any step fails (e.g., profile update, device registration, address creation, or KYC agreement),
    // the entire operation is rolled back to maintain data consistency.
    await this.prisma.$transaction(async (tx) => {
      // 1. Update User Profile
      // Replicates updateUserData logic but using the transaction client.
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
      // Replicates DeviceImplementation.registerDevice logic.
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
      // Persists the location details provided during onboarding.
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
      // Replicates KYCImplementation.saveSignedAgreement logic.
      await tx.kYCs.update({
        where: { userId: id },
        data: {
          signedAgreementId: validatedParams.identity.signedAgreementId,
        },
      });
    });

    return {
      success: true,
    };
  }

  async updateDisplayName(params: UpdateDisplayNameRequest): Promise<UpdateDisplayNameResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'Updating display name parameters');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, DisplayNameValidation, params)) as UpdateDisplayNameRequest;

    this.context.logger.debug('Params validated, ready to update display name');

    const id = this.context.currentUser?.id;

    if (!id) {
      throw new Error('User identifier is missing for display name update');
    }

    await this.prisma.users.update({
      where: {
        id,
      },
      data: {
        displayName: validatedParams.displayName,
      },
    });

    return {
      success: true,
    };
  }

  async loginOrsignup(params: LoginOrSignupRequest): Promise<LoginOrSignupResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'Login or signup parameters');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, LoginOrSingupValidation, params)) as LoginOrSignupRequest;

    this.context.logger.debug('Params validated, ready to check apple auth');

    await verifyAppleIdentityToken(AppleAuthMode.GraphQL, validatedParams.identityToken, this.context.config.providers.appStore.bundleId, this.context.logger);

    this.context.logger.debug('Apple auth validated, ready to check user');

    const user = await this.prisma.users.upsert({
      where: { providerUserId: validatedParams.providerUserId },
      update: {
        email: validatedParams.email,
        fullName: validatedParams.fullName,
        locale: validatedParams.locale,
      },
      create: {
        providerUserId: validatedParams.providerUserId,
        email: validatedParams.email,
        fullName: validatedParams.fullName,
        locale: validatedParams.locale,
      },
    });

    this.context.logger.debug({ user }, 'User found or created, ready to generate token');

    const token = await signJWS({
      sub: user.id,
      role: user.role,
    });

    return {
      token,
    };
  }

  async logout(): Promise<LogoutResponse> {
    this.context.logger.debug('logout method executed');

    const token = this.context.currentUser?.token;

    if (token) {
      this.context.logger.debug('Token found, ready to check token jti');

      const metadata = getJWTMetadata(token);

      if (metadata?.jti && metadata?.exp) {
        const exists = await this.context.memoryDatabase!.exists(metadata.jti);

        if (!exists) {
          const now = DateTime.now().toUnixInteger();
          const expirationInSeconds = metadata.exp - now;

          await this.context.memoryDatabase!.createHashSet(metadata.jti, { user: this.context.currentUser?.id || '' }, expirationInSeconds);
        }
      }
    }

    return {
      success: true,
    };
  }
}
