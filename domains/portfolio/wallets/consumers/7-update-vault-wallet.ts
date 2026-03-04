import { maskData } from '@framework/helpers/mask-data';
// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet';
import { updateVaultWalletSchema } from '@domains/portfolio/wallets/schemas';
import { createVaultSchema } from '@domains/portfolio/vaults/schemas';
import { walletsUpdateVaultWalletTopic } from '@domains/portfolio/wallets/topics';
import { createVaultTopic } from '@domains/portfolio/vaults/topics';
import { ConsumerPayload, IConsumer, ConsumerResponse } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class WalletUpdateVaultWalletConsumer implements IConsumer {
  public readonly topic: string = walletsUpdateVaultWalletTopic;
  public readonly schema: string = updateVaultWalletSchema;
  public readonly useSchemas: Array<string> = [createVaultSchema];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Updating vault wallet record...');

    const { id, providerId, address, network, vaultParams } = payload.payload;

    // Use WalletImplementation to update local record with blockchain details.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);
    await walletImpl.updateLocalWallet(id, providerId, address, network);

    return {
      topic: createVaultTopic,
      schemaName: createVaultSchema,
      payload: {
        vaultWalletId: id,
        vaultParams,
      },
      metadata: payload.metadata,
    };
  }
}
