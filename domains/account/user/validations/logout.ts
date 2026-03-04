import * as z from 'zod';

export const LogoutValidation = z.object({
  token: z.string().min(1),
});
