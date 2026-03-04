// Application imports
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { maskData } from '@framework/helpers/mask-data';

export default class PushConsumer implements IConsumer {
  public readonly topic: string = 'communications-push';
  public readonly schema: string = 'domains.communications.push.schemas.sender';
  public readonly useSchemas: Array<string> = [];

  public async processMessage(context: Context, payload: ConsumerPayload) {
    // Do nothing
    context.logger.debug({ payload: maskData(payload) }, `Payload:`);

    return {};
  }
}
