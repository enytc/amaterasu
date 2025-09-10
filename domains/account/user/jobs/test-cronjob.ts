// Application imports
import { Context } from '@framework/interfaces/context';
import { ICronJob } from '@framework/interfaces/cronjob';
import { IKafkaConsumer } from '@framework/kafka/consumer';

// Module imports
import { v4 as uuid } from 'uuid';

export default class TestCronJob implements ICronJob {
  public readonly schedule: string;
  public readonly timezone: string;
  public readonly noOverlap: boolean;
  public readonly requireDatabase: boolean;
  public readonly requireDataStreaming: boolean;
  public readonly useSchemas: string[];

  constructor() {
    this.schedule = '*/10 * * * * *';
    this.timezone = 'America/Sao_Paulo';
    this.noOverlap = false;
    this.requireDatabase = false;
    this.requireDataStreaming = true;
    this.useSchemas = ['domains.communications.email.schemas.sender'];
  }

  public async handler(context: Context, internalConsumer: IKafkaConsumer) {
    // Do nothing
    context.logger.info('Running inside job 123...');

    const topic = 'communications-email';
    const schemaName = this.useSchemas[0];

    await internalConsumer.publish({
      topic: topic,
      schemaName: schemaName,
      payload: {
        to: 'test@enytc.com',
        subject: 'Email test',
        variables: JSON.stringify({
          test: 'Test variable',
        }),
        template: 'HTML template',
      },
      metadata: {
        idempotency_key: uuid(),
      },
    });
  }
}
