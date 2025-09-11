// Application imports
import { Context } from '@framework/interfaces/context';

export type ConsumerPayload = {
  topic: string;
  partition: number;
  payload: any;
  metadata: Record<string, any>;
};

export type ConsumerResponse = {
  topic?: string;
  schemaName?: string;
  payload?: Record<string, any>;
  metadata?: Record<string, any>;
};

export type ConsumerPublish = {
  topic: string;
  schemaName: string;
  payload: any;
  metadata?: Record<string, string>;
};

export interface IConsumer {
  readonly topic: string;
  readonly requireDatabase: boolean;
  readonly requirePubSub: boolean;
  readonly useSchemas: Array<string>;
  processMessage: (context: Context, payload: ConsumerPayload) => Promise<ConsumerResponse>;
}
