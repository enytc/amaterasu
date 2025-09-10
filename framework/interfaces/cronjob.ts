// Application imports
import { Context } from '@framework/interfaces/context';
import { IKafkaConsumer } from '@framework/kafka/consumer';

export interface ICronJob {
  readonly schedule: string;
  readonly timezone: string;
  readonly noOverlap: boolean;
  readonly requireDatabase: boolean;
  readonly requireDataStreaming: boolean;
  readonly useSchemas: Array<string>;
  handler: (context: Context, internalConsumer: IKafkaConsumer) => Promise<void>;
}
