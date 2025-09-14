// Module imports
import { RedisClientType } from 'redis';

export interface IMemoryDatabase {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isHealthy(): Promise<boolean>;
  getConnection(): RedisClientType;
  createHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void>;
  updateHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void>;
  getHashSet(key: string): Promise<Record<string, string> | null>;
  deleteHashSet(key: string): Promise<void>;
  setExpiration(key: string, expirationInSeconds: number): Promise<void>;
  exists(key: string): Promise<boolean>;
  hashSetHasProperty(key: string, property: string, value: string): Promise<boolean>;
}
