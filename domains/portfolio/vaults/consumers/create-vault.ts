// Application imports
import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault';
import { createVaultSchema } from '@domains/portfolio/vaults/schemas';
import { createVaultTopic } from '@domains/portfolio/vaults/topics';
import { ConsumerPayload, IConsumer, ConsumerResponse } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { ImplementationMode } from '@framework/interfaces/implementation';
import { maskData } from '@framework/helpers/mask-data';

export default class VaultCreateVaultConsumer implements IConsumer {
  public readonly topic: string = createVaultTopic;
  public readonly schema: string = createVaultSchema;
  public readonly useSchemas: Array<string> = [];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Finalizing vault creation...');

    const userId = payload.metadata['user_id'];
    const { vaultWalletId, vaultParams } = payload.payload;

    // Delegate final record creation to VaultImplementation.
    const vaultImpl = new VaultImplementation(ImplementationMode.Consumer, context);
    await vaultImpl.createVaultRecord(userId, vaultWalletId, vaultParams);

    // Publish the completion event to GraphQL subscriptions via Redis PubSub.
    // This allows the front-end to receive a real-time notification once the async
    // multi-step wallet creation chain is finished.
    await context.pubSub?.publish('VAULT_CREATION_COMPLETED', {
      vaultCreationCompleted: {
        userId,
        success: true,
      },
    });

    context.logger.info({ userId, vaultWalletId }, 'Vault successfully created');

    return {};
  }
}
