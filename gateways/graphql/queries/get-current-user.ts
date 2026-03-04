// Application imports
import { UserImplementation } from '@domains/account/user/implementations/user';
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class GetCurrentUserQueryResolver implements IQueryResolver {
  public readonly name = 'getCurrentUser';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, _args, contextValue, _info) => {
    contextValue?.context.logger.debug('current user query executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.getCurrentUser();
  };
}
