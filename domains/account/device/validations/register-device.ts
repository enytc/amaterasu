// Module imports
import { Platform } from '@prisma/client'; // Application-wide hardware platform enumeration.
import * as z from 'zod'; // Zod validation engine.

/**
 * RegisterDeviceValidation
 *
 * HOW IT WORKS:
 * Validates the hardware metadata required to link a physical device to an account.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Security Context:** OS versions and models are critical for detecting compromised or outdated hardware.
 * **Platform Isolation:** Restricts registrations to known platforms (iOS, Android, Web) to ensure cross-device consistency.
 */
export const RegisterDeviceValidation = z.object({
  deviceId: z.string().min(1), // WHY: Unique hardware identifier.
  deviceModel: z.string().min(1), // WHY: Aids in troubleshooting and behavioral analysis.
  deviceOSVersion: z.string().min(1), // WHY: Essential for security auditing of old OS versions.
  platform: z.enum(Object.values(Platform) as [string, ...string[]]), // HOW: Forces alignment with system capabilities.
  pushToken: z.string().min(1), // WHY: Required for critical security alerts and notifications.
  location: z.string().default('Unknown'), // WHY: Captures point-of-registration geography for risk assessment.
});
