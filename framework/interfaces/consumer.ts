// Application imports
import { Context } from '@framework/interfaces/context';

export interface IKafkaConsumer {
  setConsumerService: (service: IConsumer) => void;
  connectConsumer: () => Promise<void>;
  disconnectConsumer: () => Promise<void>;
  connectPublisher: () => Promise<void>;
  disconnectPublisher: () => Promise<void>;
  run: () => Promise<void>;
  registerSchemas: (schemaPaths: Array<string>) => Promise<void>;
  publish: (args: ConsumerPublish) => Promise<void>;
}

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
