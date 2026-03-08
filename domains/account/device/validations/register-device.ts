import { Platform } from '@prisma/client';
import * as z from 'zod';

export const RegisterDeviceValidation = z.object({
  deviceId: z.string().min(1),
  deviceModel: z.string().min(1),
  deviceOSVersion: z.string().min(1),
  platform: z.enum(Object.values(Platform) as [string, ...string[]]),
  pushToken: z.string().min(1),
  location: z.string().default('Unknown'),
});
