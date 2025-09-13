// Application imports
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';

export default class TestMutationResolver implements IMutationResolver {
  public readonly name = 'test';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, _args, contextValue, _info) => {
    contextValue?.context.logger.info('Test query executed');

    return { message: contextValue?.context?.i18n?.translate('domains.account.user.test') };
  };
}
