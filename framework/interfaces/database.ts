// Module imports
import { PrismaClient } from '@prisma/client';

export interface IDatabase {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getClient(): PrismaClient;
}
