import { ConsumerPayload, IConsumer } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';

export default class EmailConsumer implements IConsumer {
  public readonly topic: string;
  public readonly requireDatabase: boolean;
  public readonly requirePubSub: boolean;
  public readonly useSchemas: string[];

  constructor() {
    this.topic = 'communications-email';
    this.requireDatabase = false;
    this.requirePubSub = false;
    this.useSchemas = ['domains.communications.email.schemas.sender'];
  }

  public async processMessage(context: Context, payload: ConsumerPayload) {
    // Do nothing
    context.logger.info({ payload }, `Payload:`);

    return {
      topic: this.topic,
      schema: this.useSchemas[0],
      payload: {
        to: 'test@enytc.com',
        subject: 'Email test',
        variables: JSON.stringify({
          test: 'Test variable',
        }),
        template: 'HTML template',
      },
      metadata: {
        currentUserId: '123',
      },
    };
  }
}
