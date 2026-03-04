// Application imports
import { UpdateUserDataResponse, UserImplementation } from '@domains/account/user/implementations/user';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class UpdateUserDataMutationResolver implements IMutationResolver {
  public readonly name = 'updateUserData';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<UpdateUserDataResponse> => {
    contextValue?.context.logger.debug('update user data mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.updateUserData(args);
  };
}
