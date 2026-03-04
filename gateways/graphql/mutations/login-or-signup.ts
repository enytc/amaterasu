// Application imports
import { LoginOrSignupResponse, UserImplementation } from '@domains/account/user/implementations/user';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class LoginOrSignupMutationResolver implements IMutationResolver {
  public readonly name = 'loginOrSignup';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<LoginOrSignupResponse> => {
    contextValue?.context.logger.debug('login or signup mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.loginOrsignup(args);
  };
}
