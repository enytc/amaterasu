// Application imports
import { IResolverContext, ISubscriptionResolver } from '@framework/interfaces/graphql';

export default class TestSubscriptionResolver implements ISubscriptionResolver {
  public readonly name = 'test';

  useFilter() {
    return {
      iterator: (_parent: any, _args: any, contextValue: IResolverContext | undefined, _info: any) => {
        contextValue?.context.logger.info('Test subscription executed');

        return contextValue?.context.pubSub?.asyncIterator('TEST') as AsyncIterator<any>;
      },
      filter: (_payload: Record<string, any>, _variables: Record<string, any>) => {
        return true;
      },
    };
  }
}
