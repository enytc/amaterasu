import { EntityTarget, ObjectLiteral, Repository } from 'typeorm';

export interface IDatabase {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getRepository<Entity extends ObjectLiteral>(entity: EntityTarget<Entity>): Repository<Entity>;
}
