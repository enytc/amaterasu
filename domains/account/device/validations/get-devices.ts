// Module imports
import * as z from 'zod'; // Zod validation engine.

/**
 * GetDevicesValidation
 *
 * HOW IT WORKS:
 * Ensures a valid 'deviceId' is provided for filtering the user's hardware list.
 *
 * WHY:
 * Necessary for the implementation to identify which device is 'current' in the result set.
 */
export const GetDevicesValidation = z.object({
  deviceId: z.string().min(1).max(255),
});
