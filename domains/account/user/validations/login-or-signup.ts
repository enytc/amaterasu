import { Locale } from '@prisma/client';
import * as z from 'zod';

export const LoginOrSingupValidation = z.object({
  fullName: z.string().min(1).max(255),
  email: z.email(),
  locale: z.enum(Object.values(Locale) as [string, ...string[]]),
  providerUserId: z.string().min(1),
  identityToken: z.string().min(1),
});
