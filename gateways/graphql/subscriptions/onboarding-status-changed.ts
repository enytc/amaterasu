// Application imports
import { IResolverContext, ISubscriptionResolver } from '@framework/interfaces/graphql';

export type OnboardingStatusChangedResponse = {
  userId: string;
  approved: boolean;
};

export default class OnboardingStatusChangedSubscriptionResolver implements ISubscriptionResolver {
  public readonly name = 'onboardingStatusChanged';

  useFilter() {
    return {
      iterator: (_parent: any, _args: any, contextValue: IResolverContext | undefined, _info: any) => {
        contextValue?.context.logger.debug('Onboarding status changed subscription executed');

        return contextValue?.context.pubSub?.asyncIterator('ONBOARDING_STATUS_CHANGED') as AsyncIterator<OnboardingStatusChangedResponse>;
      },
      filter: (payload: { onboardingStatusChanged: OnboardingStatusChangedResponse }, variables: { userId: string }) => {
        return payload.onboardingStatusChanged.userId === variables.userId;
      },
    };
  }
}
