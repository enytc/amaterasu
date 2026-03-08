// Application imports
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver contracts and types.

/**
 * GetHealthCheckQueryResolver
 *
 * Provides a liveness check for the GraphQL gateway.
 *
 * HOW IT WORKS:
 * Simply returns a successful status object after logging the execution.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Efficiency:** Liveness checks should avoid complex DB transitions or heavy logic to remain responsive.
 */
export default class GetHealthCheckQueryResolver implements IQueryResolver {
  public readonly name = 'getHealthCheck'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: No cross-service messaging involved.

  /**
   * resolve
   * WHY: Enables observability for infrastructure monitoring tools.
   */
  resolve: IResolverParams = (_parent, _args, contextValue, _info) => {
    contextValue?.context.logger.debug('health check query executed');

    return Promise.resolve({ status: true });
  };
}
