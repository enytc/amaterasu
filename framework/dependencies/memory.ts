// Module imports
import { Context } from '@framework/interfaces/context';
import { IMemoryDatabase } from '@framework/interfaces/memory';
import { createClient, RedisClientType } from 'redis';

export class MemoryDatabase implements IMemoryDatabase {
  private readonly context: Context;
  private client: RedisClientType;

  constructor(context: Context, url: string) {
    this.context = context;

    this.client = createClient({
      url,
    });

    this.client.on('error', (err) => this.context.logger.error(err, 'Redis Client Error'));
  }

  public async connect(): Promise<void> {
    if (!this.client.isOpen) {
      await this.client.connect();

      this.context.logger.info('Connected to Redis');
    }
  }

  public async disconnect(): Promise<void> {
    if (this.client.isOpen) {
      await this.client.quit();

      this.context.logger.info('Disconnected from Redis');
    }
  }

  public async isHealthy(): Promise<boolean> {
    try {
      await this.client.ping();

      return true;
    } catch (error) {
      this.context.logger.error(error, 'Redis health check failed');

      return false;
    }
  }

  public getConnection(): RedisClientType {
    return this.client;
  }

  public async createHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void> {
    await this.client.hSet(key, data);

    if (expirationInSeconds) {
      await this.client.expire(key, expirationInSeconds);
    }

    this.context.logger.info(`HashSet ${key} created`);
  }

  public async updateHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void> {
    await this.client.hSet(key, data);

    if (expirationInSeconds) {
      await this.client.expire(key, expirationInSeconds);
    }

    this.context.logger.info(`HashSet ${key} updated`);
  }

  public async getHashSet(key: string): Promise<Record<string, string> | null> {
    const data = await this.client.hGetAll(key);

    if (Object.keys(data).length === 0) {
      return null;
    }

    this.context.logger.info(`HashSet ${key} retrieved`);

    return data;
  }

  public async deleteHashSet(key: string): Promise<void> {
    await this.client.del(key);

    this.context.logger.info(`HashSet ${key} deleted`);
  }

  public async exists(key: string): Promise<boolean> {
    const result = await this.client.exists(key);

    return result === 1;
  }

  public async setExpiration(key: string, expirationInSeconds: number): Promise<void> {
    await this.client.expire(key, expirationInSeconds);

    this.context.logger.info(`Expiration for key ${key} set to ${expirationInSeconds} seconds`);
  }

  public async hashSetHasProperty(key: string, property: string, value: string): Promise<boolean> {
    const propertyValue = await this.client.hGet(key, property);
    return propertyValue === value;
  }
}

export const createMemoryDatabase = (context: Context, url: string): IMemoryDatabase => {
  return new MemoryDatabase(context, url);
};
