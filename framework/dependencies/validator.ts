// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error';

// Module imports
import * as z from 'zod';

export enum ValidatorMode {
  GraphQL,
}

export const validateInput = (mode: ValidatorMode, schema: z.ZodSchema, input: Record<string, any>): unknown => {
  try {
    return schema.parse(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      if (mode === ValidatorMode.GraphQL) {
        throwGraphQLError({
          message: 'Input validation failed',
          code: 'BAD_USER_INPUT',
          type: 'INVALID_INPUT',
          displayable: false,
          issues: error.issues,
        });
      }

      throw new Error('Validation failed');
    }
  }
};
