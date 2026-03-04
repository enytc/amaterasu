// Application imports
import { IResolver } from '@framework/interfaces/graphql';

// Module imports
import { GraphQLScalarType, Kind } from 'graphql';

const serialize = (value: any): string => {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    return new Date(value).toISOString();
  }
  return value;
};

const parseValue = (value: any): string => {
  if (typeof value !== 'string') {
    throw new Error(`Value is not a valid ISO String: ${value}`);
  }
  return new Date(value).toISOString();
};

export default class DateTimeScalarResolver implements IResolver {
  public readonly name = 'DateTime';

  public resolve(): Promise<any> {
    const DateTime = new GraphQLScalarType({
      name: 'DateTime',
      description: 'A simple DateTime scalar type',
      serialize,
      parseValue,
      parseLiteral(ast) {
        if (ast.kind === Kind.STRING) {
          return parseValue(ast.value);
        }
        return null;
      },
    });

    return Promise.resolve(DateTime);
  }
}
