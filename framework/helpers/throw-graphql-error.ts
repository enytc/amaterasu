import { GraphQLError } from 'graphql';

export const throwGraphQLError = ({
  message,
  code,
  type,
  displayable,
  issues = {},
}: {
  message: string;
  code: string;
  type: string;
  displayable: boolean;
  issues: Record<string, any>;
}) => {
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
