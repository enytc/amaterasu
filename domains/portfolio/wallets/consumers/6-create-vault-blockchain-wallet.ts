// Application imports
import { createVaultBlockchainWalletSchema, updateVaultWalletSchema } from '@domains/portfolio/wallets/schemas';
import { walletsRpcTarget, walletsServiceName } from '@domains/portfolio/wallets/services';
import { walletsCreateVaultBlockchainWalletTopic, walletsUpdateVaultWalletTopic } from '@domains/portfolio/wallets/topics';
import { maskData } from '@framework/helpers/mask-data';
import { createGrpcClient } from '@framework/helpers/create-grpc-client';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { WalletGroupType } from '@prisma/client';

export default class WalletCreateVaultBlockchainWalletConsumer implements IConsumer {
  public readonly topic: string = walletsCreateVaultBlockchainWalletTopic;
  public readonly schema: string = createVaultBlockchainWalletSchema;
  public readonly useSchemas: Array<string> = [updateVaultWalletSchema];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Creating vault blockchain wallet...');

    const { vaultWalletId, type, vaultParams } = payload.payload;

    // Use gRPC client to handle provider interaction via the WalletService.
    const client = await createGrpcClient<any>({
      protoPath: 'domains.portfolio.wallets.protos.wallet',
      target: walletsRpcTarget,
      serviceName: walletsServiceName,
    });

    const wallet = await client.CreateBlockchainWallet({
      external_id: vaultWalletId,
      type: type === WalletGroupType.ACCOUNT ? 0 : 1,
      kms_type: 1, // KMS_VAULT
    });

    return {
      topic: walletsUpdateVaultWalletTopic,
      schemaName: updateVaultWalletSchema,
      payload: {
        id: vaultWalletId,
        providerId: wallet.id,
        address: wallet.public_address,
        network: wallet.network,
        vaultParams,
      },
      metadata: payload.metadata,
    };
  }
}
