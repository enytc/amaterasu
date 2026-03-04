import * as z from 'zod';

export const DisplayNameValidation = z.object({
  displayName: z.string().min(1).max(18),
});
