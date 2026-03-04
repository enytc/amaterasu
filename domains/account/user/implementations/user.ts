import { DisplayNameValidation } from '@domains/account/user/validations/display-name';
import { LoginOrSingupValidation } from '@domains/account/user/validations/login-or-signup';
import { UpdateUserDataValidation } from '@domains/account/user/validations/update-user-data';
import { validateInput, ValidatorMode } from '@framework/dependencies/validator';
import { getJWTMetadata, signJWS } from '@framework/helpers/jws';
import type { Context } from '@framework/interfaces/context';
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation';
import { Country, Currency, DocumentType, Locale, PrismaClient, Users } from '@prisma/client';
import { AppleAuthMode, verifyAppleIdentityToken } from '@shared/helpers/apple-auth';
import { cleanDocument } from '@shared/helpers/document';
import { maskData } from '@framework/helpers/mask-data';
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
      return {
        success: false,
      };
    }

    const format = validatedParams.locale === Locale.PT ? 'dd/MM/yyyy' : 'MM/dd/yyyy';
    const dateOfBirth = DateTime.fromFormat(validatedParams.dateOfBirth, format).toJSDate();

    await this.prisma.users.update({
      where: {
        id,
      },
      data: {
        fullName: validatedParams.fullName,
        displayName: validatedParams.displayName,
        documentNumber: cleanDocument(validatedParams.documentNumber),
        documentType: validatedParams.documentType,
        country: validatedParams.country,
        currency: validatedParams.currency,
        locale: validatedParams.locale,
        dateOfBirth,
      },
    });

    return {
      success: true,
    };
  }

  async completeOnboarding(): Promise<CompleteOnboardingResponse> {
    this.context.logger.debug('complete onboarding method executed');

    const id = this.context.currentUser?.id;

    if (!id) {
      return {
        success: false,
      };
    }

    await this.prisma.users.update({
      where: {
        id,
      },
      data: {
        isOnboarded: true,
      },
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
      return {
        success: false,
      };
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
