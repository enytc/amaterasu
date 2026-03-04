import { GraphQLError } from 'graphql';

export type GraphQLErrorParams = {
  message: string;
  code: string;
  type: string;
  displayable: boolean;
  issues?: Record<string, any>;
};

export const throwGraphQLError = ({ message, code, type, displayable, issues }: GraphQLErrorParams): never => {
  throw new GraphQLError(message, {
    extensions: {
      code: code,
      type: type,
      validation_errors: issues,
      public: true,
      displayable: displayable,
    },
  });
};
