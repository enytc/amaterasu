// Application imports
import { Context } from '@framework/interfaces/context';
import { ICronJob } from '@framework/interfaces/cronjob';

// Module imports
import { v4 as uuid } from 'uuid';

export default class ArchiveConsumerEventsCronJob implements ICronJob {
  public readonly schedule: string = '*/10 * * * * *';
  public readonly timezone: string = 'America/Sao_Paulo';
  public readonly noOverlap: boolean = false;
  public readonly requireDatabase: boolean = false;
  public readonly requireDataStreaming: boolean = true;
  public readonly useSchemas: Array<string> = ['domains.communications.email.schemas.sender'];

  public async handler(context: Context) {
    // Do nothing
    context.logger.info('Running inside job 123...');

    const topic = 'communications-email';
    const schemaName = this.useSchemas[0];

    if (!context.dataStreaming) {
      throw new Error('Data streaming is not available in the context.');
    }

    await context.dataStreaming.publish({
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
