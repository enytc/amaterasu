import { Context } from "@framework/interfaces/context";
import { ConsumerPayload, IConsumer } from "@framework/interfaces/consumer";

export default class EmailConsumer implements IConsumer {
  public readonly topic: string;
  public readonly requireDatabase: boolean;
  public readonly requirePubSub: boolean;
  public readonly useSchemas: string[];

  constructor() {
    this.topic = "communications-email";
    this.requireDatabase = false;
    this.requirePubSub = false;
    this.useSchemas = ["domains.communications.email.schemas.sender"];
  }

  public async processMessage(context: Context, payload: ConsumerPayload) {
    // Do nothing
    context.logger.info({ message: payload.message }, 'Message: %s');
  };
}
