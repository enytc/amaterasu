import { maskData } from '@framework/helpers/mask-data';
// Application imports
import { WalletImplementation } from '@domains/portfolio/wallets/implementations/wallet';
import { createAccountBlockchainWalletSchema, createAccountWalletSchema } from '@domains/portfolio/wallets/schemas';
import { walletsCreateAccountBlockchainWalletTopic, walletsCreateAccountWalletTopic } from '@domains/portfolio/wallets/topics';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { ImplementationMode } from '@framework/interfaces/implementation';
import { WalletType } from '@prisma/client';

export default class WalletCreateAccountWalletConsumer implements IConsumer {
  public readonly topic: string = walletsCreateAccountWalletTopic;
  public readonly schema: string = createAccountWalletSchema;
  public readonly useSchemas: Array<string> = [createAccountBlockchainWalletSchema];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Creating account wallet record...');

    const userId = payload.metadata['user_id'];
    const { vaultParams } = payload.payload;

    // Delegate business logic to WalletImplementation.
    const walletImpl = new WalletImplementation(ImplementationMode.Consumer, context);
    const wallet = await walletImpl.createLocalWallet(userId, WalletType.ACCOUNT);

    return {
      topic: walletsCreateAccountBlockchainWalletTopic,
      schemaName: createAccountBlockchainWalletSchema,
      payload: {
        accountWalletId: wallet.id,
        type: WalletType.ACCOUNT,
        vaultParams,
      },
      metadata: payload.metadata,
    };
  }
}
