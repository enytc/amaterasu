// Application imports
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql';

export default class GetHealthCheckQueryResolver implements IQueryResolver {
  public readonly name = 'getHealthCheck';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, _args, contextValue, _info) => {
    contextValue?.context.logger.debug('health check query executed');

    return Promise.resolve({ status: true });
  };
}
