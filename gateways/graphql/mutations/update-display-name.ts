// Application imports
import { UpdateDisplayNameResponse, UserImplementation } from '@domains/account/user/implementations/user'; // User domain logic.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * UpdateDisplayNameMutationResolver
 *
 * Allows the user to change their public-facing display name.
 *
 * HOW IT WORKS:
 * Passes the new name to 'UserImplementation' for persistence.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Simplicity:** Thin resolver handles the API entry, while the domain handles the actual DB update.
 */
export default class UpdateDisplayNameMutationResolver implements IMutationResolver {
  public readonly name = 'updateDisplayName'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: Synchronous profile update.

  /**
   * resolve
   * WHY: Enables account personalization through a simple API call.
   */
  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<UpdateDisplayNameResponse> => {
    contextValue?.context.logger.debug('update display name mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.updateDisplayName(args);
  };
}
