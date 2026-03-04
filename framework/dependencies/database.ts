// Application imports
import { Context } from '@framework/interfaces/context'; // Interface for the application context (dependency injection container).
import { IDatabase } from '@framework/interfaces/database'; // Interface definition for the database wrapper.

// Module imports
import { PrismaClient } from '@prisma/client'; // The generated Prisma Client library.

/**
 * Database Class
 * Wrapper around PrismaClient to manage database connections and health checks.
 * Designed to be a singleton within the application context.
 */
export class Database implements IDatabase {
  private readonly context: Context; // Reference to the global context for logging.
  private readonly prisma: PrismaClient; // The underlying Prisma Client instance.

  /**
   * Initializes the Database wrapper.
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;

    // Initialize Prisma Client.
    // Note: In a serverless environment, connection pooling (e.g., PgBouncer, Prisma Data Proxy)
    // should be configured in the DATABASE_URL environment variable.
    this.prisma = new PrismaClient();
  }

  /**
   * Establishes a connection to the database.
   * Explicit connection is preferred during startup to fail fast if the DB is unreachable.
   */
  public async connect() {
    try {
      await this.prisma.$connect();

      this.context.logger.info('Database connection established');
    } catch (error) {
      this.context.logger.error(error, 'Error establishing database connection');

      // Re-throw to prevent the application from starting in an unhealthy state.
      throw error;
    }
  }

  /**
   * Gracefully closes the database connection.
   * Essential for clean shutdowns to prevent leaking connections.
   */
  public async disconnect() {
    await this.prisma.$disconnect();

    this.context.logger.info('Database connection closed');
  }

  /**
   * Returns the raw Prisma Client instance.
   * Useful for accessing Prisma models directly in services/repositories.
   */
  public getClient(): PrismaClient {
    return this.prisma;
  }

  /**
   * Performs a health check by executing a lightweight query.
   * Used by Kubernetes liveness/readiness probes.
   *
   * @returns True if the database is reachable, otherwise False.
   */
  public async isHealthy(): Promise<boolean> {
    try {
      // Execute a trivial query (SELECT 1) to verify connectivity and responsiveness.
      // We rely on the driver's default timeout to avoid hanging indefinitely.
      await this.prisma.$queryRaw`SELECT 1`;

      return true;
    } catch (error) {
      this.context.logger.error(error, 'Database health check failed');

      return false;
    }
  }
}

/**
 * Factory function to create a Database instance.
 * @param context The application context.
 * @returns A new Database instance.
 */
export const createDatabase = (context: Context) => {
  return new Database(context);
};
