// Application imports
import { GetDevicesValidation } from '@domains/account/device/validations/get-devices'; // Schema for retrieving user hardware list.
import { RegisterDeviceValidation } from '@domains/account/device/validations/register-device'; // Schema for linking new hardware.
import { validateInput, ValidatorMode } from '@framework/dependencies/validator'; // WHY: Centralized validation to enforce strict security constraints.
import { maskData } from '@framework/helpers/mask-data'; // WHY: Security: Prevents device metadata leaks in logs.
import { Context } from '@framework/interfaces/context'; // Universal dependency container for request-scoped state.
import { Implementation, ImplementationMode } from '@framework/interfaces/implementation'; // Core implementation patterns.
import { Platform, PrismaClient } from '@prisma/client'; // WHY: Database types for strict hardware platform tracking.

//
//
// GetDevices types
//
//

/**
 * GetDevicesRequest
 * WHY: Captures the 'deviceId' to determine which device is 'current' in the result set.
 */
export type GetDevicesRequest = {
  deviceId: string;
};

/**
 * DeviceResponse
 * WHY: Explicitly defines the shape of device records returned to the frontend.
 */
export type DeviceResponse = {
  id: string;
  userId: string;
  deviceId: string;
  deviceModel: string;
  deviceOSVersion: string;
  platform: Platform;
  location: string;
  lastUsedAt: Date;
  current: boolean; // WHY: UI aid to highlight the active session device.
  createdAt: Date;
  updatedAt: Date;
};

//
//
// RegisterDevice types
//
//

/**
 * RegisterDeviceRequest
 * WHY: Captures hardware and OS context for security monitoring and push notifications.
 */
export type RegisterDeviceRequest = {
  deviceId: string;
  deviceModel: string;
  deviceOSVersion: string;
  platform: Platform;
  pushToken: string;
  location: string;
};

/**
 * RegisterDeviceResponse
 * WHY: Confirms device linkage status.
 */
export type RegisterDeviceResponse = {
  success: boolean;
};

//
//
// RemoveDevice types
//
//

/**
 * RemoveDeviceRequest
 * WHY: Targets a specific hardware record for de-registration.
 */
export type RemoveDeviceRequest = {
  id: string;
};

/**
 * RemoveDeviceResponse
 * WHY: Confirms removal success.
 */
export type RemoveDeviceResponse = {
  success: boolean;
};

/**
 * DeviceImplementation
 *
 * Manages the lifecycle of user hardware devices used for authentication and notifications.
 *
 * HOW IT WORKS:
 * Extends the base 'Implementation' to interact with the 'devices' table via Prisma.
 * Tracks hardware metadata (model, OS, platform) to maintain a secure device registry.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Security Auditing:** Maintaining a history of devices allows for anomaly detection and session management.
 * **MFA Foundation:** Reliable device registration is the first step toward hardware-backed security.
 */
export class DeviceImplementation extends Implementation<Context> {
  private prisma: PrismaClient;

  /**
   * constructor
   * HOW: Initializes the Prisma client from the injected context.
   */
  constructor(mode: ImplementationMode, context: Context | undefined) {
    super(mode, context);

    this.prisma = this.context.database!.getClient();
  }

  /**
   * getDevices
   *
   * Lists all registered hardware linked to the current user account.
   *
   * HOW IT WORKS:
   * 1. Validates input and extracts 'userId' from context.
   * 2. Queries 'devices' table for matching user records.
   * 3. Annotates the 'current' device based on the provided 'deviceId' (usually from the request header).
   *
   * WHY: Allows users to audit their active devices and identify unauthorized hardware.
   */
  async getDevices(params: GetDevicesRequest): Promise<Array<DeviceResponse>> {
    this.context.logger.debug({ params: maskData(params) }, 'Get devices parameters');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, GetDevicesValidation, params)) as GetDevicesRequest;

    this.context.logger.debug('Params validated, ready to get devices');

    const userId = this.context.currentUser?.id;

    if (!userId) {
      // WHY: Returns an empty set if the user is unauthenticated to prevent data leakage.
      return [];
    }

    const devices = await this.prisma.devices.findMany({
      where: {
        userId,
      },
    });

    return devices.map((device) => ({
      ...device,
      // HOW: Logic check to label the device initiating the current request.
      current: device.deviceId === validatedParams.deviceId,
    }));
  }

  /**
   * registerDevice
   *
   * Links a new piece of hardware to the user account or updates existing metadata.
   *
   * HOW IT WORKS:
   * 1. Validates the hardware metadata (Model, OS, Platform).
   * 2. Performs an 'upsert' based on the composite key (deviceId, userId).
   * 3. Ensures the latest 'pushToken' and 'location' are recorded.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Idempotency:** Using 'upsert' prevents duplicate records for the same hardware-user pair during re-installs.
   * **Persistence:** Always captures the most recent device state for reliable notification delivery.
   */
  async registerDevice(params: RegisterDeviceRequest): Promise<RegisterDeviceResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'Register device parameters');

    const validatedParams = (await validateInput(ValidatorMode.GraphQL, RegisterDeviceValidation, params)) as RegisterDeviceRequest;

    this.context.logger.debug('Params validated, ready to register device');

    const userId = this.context.currentUser?.id;

    if (!userId) {
      // WHY: Registration MUST be tied to an authenticated identity for trust.
      return {
        success: false,
      };
    }

    // HOW: Standardizes device tracking using a composite unique constraint.
    await this.prisma.devices.upsert({
      where: {
        deviceId_userId: {
          deviceId: validatedParams.deviceId,
          userId,
        },
      },
      update: {
        // WHY: Updates metadata if the hardware is already known (e.g., OS update or token change).
        deviceModel: validatedParams.deviceModel,
        deviceOSVersion: validatedParams.deviceOSVersion,
        platform: validatedParams.platform,
        pushToken: validatedParams.pushToken,
        location: validatedParams.location,
      },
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

  /**
   * removeDeviceById
   *
   * Safely de-registers a piece of hardware from the user's account.
   *
   * HOW IT WORKS:
   * 1. Extracts 'userId' to ensure scoping.
   * 2. Executes a targeted 'delete' where both 'id' and 'userId' match.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Security Scoping:** By including 'userId' in the 'where' clause, we prevent users from
   * accidentally or maliciously deleting devices belonging to other accounts.
   */
  async removeDeviceById(params: RemoveDeviceRequest): Promise<RemoveDeviceResponse> {
    this.context.logger.debug({ params: maskData(params) }, 'Remove device parameters');

    const userId = this.context.currentUser?.id;

    if (!userId) {
      return {
        success: false,
      };
    }

    // HOW: Ensures atomicity and security by scoping the deletion to the owner.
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
