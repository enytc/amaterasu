import * as z from 'zod';

export const UserValidation = z.object({
  username: z.string(),
});
