// Application imports
import { UpdateDisplayNameResponse, UserImplementation } from '@domains/account/user/implementations/user';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class UpdateDisplayNameMutationResolver implements IMutationResolver {
  public readonly name = 'updateDisplayName';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<UpdateDisplayNameResponse> => {
    contextValue?.context.logger.debug('update display name mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.updateDisplayName(args);
  };
}
