// Application imports
import { UpdateUserDataResponse, UserImplementation } from '@domains/account/user/implementations/user'; // User domain logic.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts and types.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * UpdateUserDataMutationResolver
 *
 * Updates non-critical user profile information (e.g., notification preferences).
 *
 * HOW IT WORKS:
 * Instantiates 'UserImplementation' and triggers a partial update of the user record.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Validation:** The domain layer ensures that only authorized fields are modified and validates the data formats.
 */
export default class UpdateUserDataMutationResolver implements IMutationResolver {
  public readonly name = 'updateUserData'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: Direct update, no Kafka events for this sync flow.

  /**
   * resolve
   * WHY: Provides a safe gateway for user profile modifications.
   */
  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<UpdateUserDataResponse> => {
    contextValue?.context.logger.debug('update user data mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.updateUserData(args);
  };
}
