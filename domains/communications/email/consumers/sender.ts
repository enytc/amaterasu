// Application imports
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';

export default class EmailConsumer implements IConsumer {
  public readonly topic: string = 'communications-email';
  public readonly requireDatabase: boolean = false;
  public readonly requirePubSub: boolean = false;
  public readonly useSchemas: Array<string> = ['domains.communications.email.schemas.sender'];

  public async processMessage(context: Context, payload: ConsumerPayload) {
    // Do nothing
    context.logger.info({ payload }, `Payload:`);

    return {};
  }
}
