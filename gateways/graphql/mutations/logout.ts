// Application imports
import { LogoutResponse, UserImplementation } from '@domains/account/user/implementations/user'; // User domain logic.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * LogoutMutationResolver
 *
 * Terminates the user's active session and revokes JWS tokens.
 *
 * HOW IT WORKS:
 * Instantiates 'UserImplementation' and triggers the session destruction logic.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Security:** Logout must involve coordinated state changes (e.g., JTI revocation) which are encapsulated in the domain.
 */
export default class LogoutMutationResolver implements IMutationResolver {
  public readonly name = 'logout'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: No async Kafka orchestration required.

  /**
   * resolve
   * WHY: Ensures that the user's tokens are invalidated across the ecosystem.
   */
  resolve: IResolverParams = (_parent, _args, contextValue, _info): Promise<LogoutResponse> => {
    contextValue?.context.logger.debug('logout mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.logout();
  };
}
