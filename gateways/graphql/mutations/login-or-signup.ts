// Application imports
import { LoginOrSignupResponse, UserImplementation } from '@domains/account/user/implementations/user'; // User domain logic and response types.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts and types.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * LoginOrSignupMutationResolver
 *
 * Handles the unified authentication flow for creating new users or logging in existing ones.
 *
 * HOW IT WORKS:
 * Instantiates 'UserImplementation' and delegates the complex identity verification and token issuance logic.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Centralized Auth:** Business logic for authentication (JWS, provider verification) is encapsulated within the 'User' domain.
 */
export default class LoginOrSignupMutationResolver implements IMutationResolver {
  public readonly name = 'loginOrSignup'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: Synchronous auth flow, no async events needed at this entry.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Logs the mutation start.
   * 2. Executes 'user.loginOrsignup(args)' which handles OIDC/OAuth verification.
   */
  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<LoginOrSignupResponse> => {
    // WHY: Auditing auth attempts is critical for security monitoring.
    contextValue?.context.logger.debug('login or signup mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.loginOrsignup(args);
  };
}
