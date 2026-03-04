// Application imports
import { createAccountBlockchainWalletSchema, updateAccountWalletSchema } from '@domains/portfolio/wallets/schemas';
import { walletsRpcTarget, walletsServiceName } from '@domains/portfolio/wallets/services';
import { walletsCreateAccountBlockchainWalletTopic, walletsUpdateAccountWalletTopic } from '@domains/portfolio/wallets/topics';
import { maskData } from '@framework/helpers/mask-data';
import { createGrpcClient } from '@framework/helpers/create-grpc-client';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { WalletGroupType } from '@prisma/client';

export default class WalletCreateAccountBlockchainWalletConsumer implements IConsumer {
  public readonly topic: string = walletsCreateAccountBlockchainWalletTopic;
  public readonly schema: string = createAccountBlockchainWalletSchema;
  public readonly useSchemas: Array<string> = [updateAccountWalletSchema];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Creating account blockchain wallet...');

    const { accountWalletId, type, vaultParams } = payload.payload;

    // Use gRPC client to handle provider interaction via the WalletService.
    const client = await createGrpcClient<any>({
      protoPath: 'domains.portfolio.wallets.protos.wallet',
      target: walletsRpcTarget,
      serviceName: walletsServiceName,
    });

    const wallet = await client.CreateBlockchainWallet({
      external_id: accountWalletId,
      type: type === WalletGroupType.ACCOUNT ? 0 : 1,
      kms_type: 0, // KMS_ACCOUNT
    });

    return {
      topic: walletsUpdateAccountWalletTopic,
      schemaName: updateAccountWalletSchema,
      payload: {
        id: accountWalletId,
        providerId: wallet.id,
        address: wallet.public_address,
        network: wallet.network,
        vaultParams,
      },
      metadata: payload.metadata,
    };
  }
}
