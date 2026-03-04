import { GetDevicesValidation } from '@domains/account/device/validations/get-devices';
import { RegisterDeviceValidation } from '@domains/account/device/validations/register-device';
import { validateInput, ValidatorMode } from '@framework/dependencies/validator';
import { Context } from '@framework/interfaces/context';
import { maskData } from '@framework/helpers/mask-data';
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation';
import { Platform, PrismaClient } from '@prisma/client';

//
//
// GetDevices types
//
//

export type GetDevicesRequest = {
  deviceId: string;
};

export type DeviceResponse = {
  id: string;
  userId: string;
  deviceId: string;
  deviceModel: string;
  deviceOSVersion: string;
  platform: Platform;
  location: string;
  lastUsedAt: Date;
  current: boolean;
  createdAt: Date;
  updatedAt: Date;
};

//
//
// RegisterDevice types
//
//

export type RegisterDeviceRequest = {
  deviceId: string;
  deviceModel: string;
  deviceOSVersion: string;
  platform: Platform;
  pushToken: string;
  location: string;
};

export type RegisterDeviceResponse = {
  success: boolean;
};

//
//
// RemoveDevice types
//
//

export type RemoveDeviceRequest = {
  id: string;
};

export type RemoveDeviceResponse = {
  success: boolean;
};

export class DeviceImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  async getDevices(params: GetDevicesRequest): Promise<Array<DeviceResponse>> {
    this.context.logger.debug({ params: maskData(params) }, 'Get devices parameters');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, GetDevicesValidation, params)) as GetDevicesRequest;

    this.context.logger.debug('Params validated, ready to get devices');

    const userId = this.context.currentUser?.id;

    if (!userId) {
      return [];
    }

    const devices = await this.prisma.devices.findMany({
      where: {
        userId,
      },
    });

    return devices.map((device) => ({
      ...device,
      current: device.deviceId === validatedParams.deviceId,
    }));
  }

  async registerDevice(params: RegisterDeviceRequest): Promise<RegisterDeviceResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'Register device parameters');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, RegisterDeviceValidation, params)) as RegisterDeviceRequest;

    this.context.logger.debug('Params validated, ready to register device');

    const userId = this.context.currentUser?.id;

    if (!userId) {
      return {
        success: false,
      };
    }

    await this.prisma.devices.upsert({
      where: {
        deviceId_userId: {
          deviceId: validatedParams.deviceId,
          userId,
        },
      },
      update: {},
      create: {
        userId,
        deviceId: validatedParams.deviceId,
        deviceModel: validatedParams.deviceModel,
        deviceOSVersion: validatedParams.deviceOSVersion,
        platform: validatedParams.platform,
        pushToken: validatedParams.pushToken,
        location: validatedParams.location,
      },
    });

    return {
      success: true,
    };
  }

  async removeDeviceById(params: RemoveDeviceRequest): Promise<RemoveDeviceResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'Remove device parameters');

    const userId = this.context.currentUser?.id;

    if (!userId) {
      return {
        success: false,
      };
    }

    await this.prisma.devices.delete({
      where: {
        id: params.id,
        userId,
      },
    });

    return {
      success: true,
    };
  }
}
