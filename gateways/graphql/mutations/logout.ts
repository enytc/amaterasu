// Application imports
import { LogoutResponse, UserImplementation } from '@domains/account/user/implementations/user';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class LogoutMutationResolver implements IMutationResolver {
  public readonly name = 'logout';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, _args, contextValue, _info): Promise<LogoutResponse> => {
    contextValue?.context.logger.debug('logout mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.logout();
  };
}
