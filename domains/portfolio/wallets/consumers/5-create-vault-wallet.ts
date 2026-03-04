import { maskData } from '@framework/helpers/mask-data';
// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet';
import { createVaultBlockchainWalletSchema, createVaultWalletSchema } from '@domains/portfolio/wallets/schemas';
import { walletsCreateVaultBlockchainWalletTopic, walletsCreateVaultWalletTopic } from '@domains/portfolio/wallets/topics';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { ImplementationMode } from '@framework/interfaces/implementation';
import { WalletType } from '@prisma/client';

export default class WalletCreateVaultWalletConsumer implements IConsumer {
  public readonly topic: string = walletsCreateVaultWalletTopic;
  public readonly schema: string = createVaultWalletSchema;
  public readonly useSchemas: Array<string> = [createVaultBlockchainWalletSchema];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Creating vault wallet record...');

    const userId = payload.metadata['user_id'];
    const { vaultParams } = payload.payload;

    // Use WalletImplementation to manage local record creation.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);
    const wallet = await walletImpl.createLocalWallet(userId, WalletType.VAULT);

    return {
      topic: walletsCreateVaultBlockchainWalletTopic,
      schemaName: createVaultBlockchainWalletSchema,
      payload: {
        vaultWalletId: wallet.id,
        type: WalletType.VAULT,
        vaultParams,
      },
      metadata: payload.metadata,
    };
  }
}
