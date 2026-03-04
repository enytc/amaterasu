// Application imports
import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { maskData } from '@framework/helpers/mask-data';

export default class EmailConsumer implements IConsumer {
  public readonly topic: string = 'communications-email';
  public readonly schema: string = 'domains.communications.email.schemas.sender';
  public readonly useSchemas: Array<string> = [];

  public async processMessage(context: Context, payload: ConsumerPayload) {
    // Do nothing
    context.logger.debug({ payload: maskData(payload) }, `Payload:`);

    return {};
  }
}
