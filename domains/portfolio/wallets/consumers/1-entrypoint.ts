// Application imports
import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault';
import { walletEntrypointSchema, createAccountWalletSchema } from '@domains/portfolio/wallets/schemas';
import { walletEntrypointTopic, walletsCreateAccountWalletTopic } from '@domains/portfolio/wallets/topics';
import { ConsumerPayload, ConsumerResponse, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { ImplementationMode } from '@framework/interfaces/implementation';
import { maskData } from '@framework/helpers/mask-data';

export default class WalletEntrypointConsumer implements IConsumer {
  public readonly topic: string = walletEntrypointTopic;
  public readonly schema: string = walletEntrypointSchema;
  public readonly useSchemas: Array<string> = [createAccountWalletSchema];

  public async processMessage(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    context.logger.debug({ payload: maskData(payload) }, 'Processing wallet entrypoint request...');

    const { period, strategy } = payload.payload;

    // Use VaultImplementation to handle domain-specific calculations.
    const vaultImpl = new VaultImplementation(ImplementationMode.Consumer, context);
    const { startedAt, unlockAt } = vaultImpl.calculateTimestamps(period);

    return {
      topic: walletsCreateAccountWalletTopic,
      schemaName: createAccountWalletSchema,
      payload: {
        vaultParams: {
          period,
          strategy,
          startedAt,
          unlockAt,
        },
      },
      metadata: payload.metadata,
    };
  }
}
