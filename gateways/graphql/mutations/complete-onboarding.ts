// Application imports
import { CompleteOnboardingRequest, CompleteOnboardingResponse, UserImplementation } from '@domains/account/user/implementations/user'; // User domain logic.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * CompleteOnboardingMutationResolver
 *
 * Finalizes the user profile setup after registration.
 *
 * HOW IT WORKS:
 * Extracts user profile and device metadata from 'args' and passes them to 'UserImplementation'.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Safety:** Onboarding is a complex state transition that requires multi-step validation in the domain layer.
 */
export default class CompleteOnboardingMutationResolver implements IMutationResolver {
  public readonly name = 'completeOnboarding'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: No async Kafka orchestration yet.

  /**
   * resolve
   * WHY: Triggers the transition of user state from 'REGISTERED' to 'ONBOARDED'.
   */
  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<CompleteOnboardingResponse> => {
    contextValue?.context.logger.debug('complete onboarding mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    // HOW: Manual cast to 'CompleteOnboardingRequest' to satisfy domain typing.
    return user.completeOnboarding(args as CompleteOnboardingRequest);
  };
}
