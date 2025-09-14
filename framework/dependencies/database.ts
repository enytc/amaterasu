// Application imports
import { Context } from '@framework/interfaces/context';
import { IDatabase } from '@framework/interfaces/database';

// Module imports
import { PrismaClient } from '@prisma/client';

export class Database implements IDatabase {
  private readonly context: Context;
  private readonly prisma: PrismaClient;

  constructor(context: Context) {
    this.context = context;

    this.prisma = new PrismaClient();
  }

  public async connect() {
    try {
      await this.prisma.$connect();

      this.context.logger.info('Database connection established');
    } catch (error) {
      this.context.logger.error(error, 'Error establishing database connection');

      throw error;
    }
  }

  public async disconnect() {
    await this.prisma.$disconnect();

    this.context.logger.info('Database connection closed');
  }

  public getClient(): PrismaClient {
    return this.prisma;
  }
}

export const createDatabase = (context: Context) => {
  return new Database(context);
};
