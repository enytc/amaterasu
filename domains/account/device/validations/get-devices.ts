import * as z from 'zod';

export const GetDevicesValidation = z.object({
  deviceId: z.string().min(1).max(255),
});
