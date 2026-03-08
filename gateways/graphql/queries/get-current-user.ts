// Application imports
import { UserImplementation } from '@domains/account/user/implementations/user'; // Domain logic for user-related actions.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver contracts and types.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode for domain logic.

/**
 * GetCurrentUserQueryResolver
 *
 * Exposes the currently authenticated user's profile information.
 *
 * HOW IT WORKS:
 * Instantiates the 'UserImplementation' in GraphQL mode and delegates the retrieval to the domain layer.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Thin Resolvers:** Resolutions should contain minimal logic, acting only as a gateway to the business domain.
 */
export default class GetCurrentUserQueryResolver implements IQueryResolver {
  public readonly name = 'getCurrentUser'; // HOW: Matches the field name in the GraphQL Query type.
  public readonly useSchemas = []; // WHY: No specific Avro schemas required for this synchronous query.

  /**
   * resolve
   *
   * Main entry point for the GraphQL engine.
   *
   * HOW IT WORKS:
   * 1. Logs the execution for auditing and debugging.
   * 2. Executes the 'getCurrentUser' domain logic which returns the user from context.
   */
  resolve: IResolverParams = (_parent, _args, contextValue, _info) => {
    // WHY: Provides visibility into API usage patterns.
    contextValue?.context.logger.debug('current user query executed');

    // HOW: The context is passed to the implementation to provide access to DB and logger.
    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.getCurrentUser();
  };
}
