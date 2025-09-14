// Application imports
import config from '@config/configuration';
import { Context } from '@framework/interfaces/context';
import { IDatabase } from '@framework/interfaces/database';

// Module imports
import { parse } from 'pg-connection-string';
import { DataSource, EntityTarget, ObjectLiteral, Repository } from 'typeorm';

export class Database implements IDatabase {
  private readonly context: Context;
  private readonly dataSource: DataSource;

  constructor(context: Context) {
    this.context = context;

    const databaseConfig = parse(config.framework.cockroachdb.url);

    this.dataSource = new DataSource({
      type: 'cockroachdb',
      host: databaseConfig.host ?? undefined,
      port: databaseConfig.port ? Number(databaseConfig.port) : undefined,
      username: databaseConfig.user,
      password: databaseConfig.password,
      database: databaseConfig.database ?? undefined,
      synchronize: config.environment.isDev ? true : false,
      logging: config.framework.cockroachdb.logging,
      entities: [`${process.cwd()}/domains/**/entities/*.ts`],
      migrations: [`${process.cwd()}/domains/**/migrations/*.ts`],
      subscribers: [`${process.cwd()}/domains/**/subscribers/*.ts`],
      timeTravelQueries: config.framework.cockroachdb.timeTravelQueries,
    });
  }

  public async connect() {
    try {
      await this.dataSource.initialize();

      this.context.logger.info('Database connection established');
    } catch (error) {
      this.context.logger.error(error, 'Error establishing database connection');

      throw error;
    }
  }

  public async disconnect() {
    if (this.dataSource.isInitialized) {
      await this.dataSource.destroy();
    }

    this.context.logger.info('Database connection closed');
  }

  public getRepository<Entity extends ObjectLiteral>(entity: EntityTarget<Entity>): Repository<Entity> {
    return this.dataSource.getRepository(entity);
  }
}

export const createDatabase = (context: Context) => {
  return new Database(context);
};
