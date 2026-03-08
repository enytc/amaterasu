// Application imports
import { CompleteOnboardingRequest, CompleteOnboardingResponse, UserImplementation } from '@domains/account/user/implementations/user';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class CompleteOnboardingMutationResolver implements IMutationResolver {
  public readonly name = 'completeOnboarding';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<CompleteOnboardingResponse> => {
    contextValue?.context.logger.debug('complete onboarding mutation executed');

    const user = new UserImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return user.completeOnboarding(args as CompleteOnboardingRequest);
  };
}
