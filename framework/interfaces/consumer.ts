import { Context } from '@framework/interfaces/context';

export type ConsumerPayload = {
  topic: string;
  partition: number;
  metadata: Record<string, any>;
  message: any;
};

export type ConsumerResponse = {
  topic?: string;
  schema?: string;
  payload?: Record<string, any>;
  metadata?: Record<string, any>;
};

export interface IConsumer {
  readonly topic: string;
  readonly requireDatabase: boolean;
  readonly requirePubSub: boolean;
  readonly useSchemas: Array<string>;
  processMessage: (context: Context, payload: ConsumerPayload) => Promise<ConsumerResponse>;
}
