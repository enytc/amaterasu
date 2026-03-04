import { maskData } from '@framework/helpers/mask-data';
// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet';
import { updateAccountWalletSchema, createVaultWalletSchema } from '@domains/portfolio/wallets/schemas';
import { walletsUpdateAccountWalletTopic, walletsCreateVaultWalletTopic } from '@domains/portfolio/wallets/topics';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class WalletUpdateAccountWalletConsumer implements IConsumer {
  public readonly topic: string = walletsUpdateAccountWalletTopic;
  public readonly schema: string = updateAccountWalletSchema;
  public readonly useSchemas: Array<string> = [createVaultWalletSchema];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Updating account wallet record...');

    const { id, providerId, address, network, vaultParams } = payload.payload;

    // Use WalletImplementation to handle database update correctly.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);
    await walletImpl.updateLocalWallet(id, providerId, address, network);

    return {
      topic: walletsCreateVaultWalletTopic,
      schemaName: createVaultWalletSchema,
      payload: {
        vaultParams,
      },
      metadata: payload.metadata,
    };
  }
}
