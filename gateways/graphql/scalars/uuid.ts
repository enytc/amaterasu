// Application imports
import { validateUUID } from '@framework/helpers/uuid';
import { IResolver } from '@framework/interfaces/graphql';

// Module imports
import { GraphQLScalarType, Kind } from 'graphql';

const validate = (value: any): string => {
  if (typeof value !== 'string' || !validateUUID(value)) {
    throw new Error(`Value is not a valid UUID: ${value}`);
  }
  return value;
};

export default class UUIDScalarResolver implements IResolver {
  public readonly name = 'UUID';

  public resolve(): Promise<any> {
    const UUID = new GraphQLScalarType({
      name: 'UUID',
      description: 'A simple UUID scalar type',
      serialize: validate,
      parseValue: validate,
      parseLiteral(ast) {
        if (ast.kind === Kind.STRING) {
          return validate(ast.value);
        }
        return null;
      },
    });

    return Promise.resolve(UUID);
  }
}
