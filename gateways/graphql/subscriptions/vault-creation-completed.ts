// Application imports
import { IResolverContext, ISubscriptionResolver } from '@framework/interfaces/graphql'; // Interfaces for GraphQL resolver and context.

/**
 * VaultCreationCompletedResponse Type
 * Defines the structure of the data emitted when a vault creation process finishes.
 */
export type VaultCreationCompletedResponse = {
  userId: string; // The unique identifier of the user who owns the vault.
  success: boolean; // Indicates if the vault and wallet were created successfully.
};

/**
 * VaultCreationCompletedSubscriptionResolver Class
 *
 * This resolver handles the 'vaultCreationCompleted' subscription, which allows
 * clients to receive real-time updates when their custodial vault is ready.
 */
export default class VaultCreationCompletedSubscriptionResolver implements ISubscriptionResolver {
  public readonly name = 'vaultCreationCompleted';

  /**
   * Configures the subscription filter and iterator.
   *
   * HOW IT WORKS:
   * 1. Listens to the 'VAULT_CREATION_COMPLETED' event published via Redis PubSub.
   * 2. Filters the events to ensure users only receive notifications intended for them.
   *
   * @returns An object containing the async iterator and the filter logic.
   */
  useFilter() {
    return {
      /**
       * Subscribes to the specific PubSub topic.
       */
      iterator: (_parent: any, _args: any, contextValue: IResolverContext | undefined, _info: any) => {
        contextValue?.context.logger.debug('Vault creation completed subscription executed');

        // Return the async iterator for the specific Redis topic.
        return contextValue?.context.pubSub?.asyncIterator('VAULT_CREATION_COMPLETED') as AsyncIterator<VaultCreationCompletedResponse>;
      },
      /**
       * Filters incoming messages based on the requested userId.
       */
      filter: (payload: { vaultCreationCompleted: VaultCreationCompletedResponse }, variables: { userId: string }) => {
        // Only deliver the message if the userId matches the one provided in the subscription.
        return payload.vaultCreationCompleted.userId === variables.userId;
      },
    };
  }
}
