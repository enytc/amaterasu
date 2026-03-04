// Application imports
import { IResolver } from '@framework/interfaces/graphql';

// Module imports
import { GraphQLJSON } from 'graphql-type-json';

export default class JSONScalarResolver implements IResolver {
  public readonly name = 'JSON';

  public resolve(): Promise<any> {
    return Promise.resolve(GraphQLJSON);
  }
}
