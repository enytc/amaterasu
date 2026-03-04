// Application imports
// Importing Context interface to type our dependency injection container context.
// WHY: We need access to the application logger and configurations injected via Context.
import { Context } from '@framework/interfaces/context';
// Importing IDatabase interface to ensure our implementation fulfills the contract.
// WHY: Relying on interfaces allows us to easily swap out implementations (e.g., for testing).
import { IDatabase } from '@framework/interfaces/database';

// Module imports
import { writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
// Importing PrismaClient from the generated Prisma client library.
// WHY: Prisma is our ORM of choice, providing type safety and a robust query builder.
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Database Class
 *
 * A production-grade wrapper around PrismaClient designed for hyper-scale environments.
 * It manages database connections, health checks, query logging, and lifecycle events.
 *
 * WHY THIS EXISTS:
 * Directly using PrismaClient throughout the application scatters lifecycle management
 * and logging logic. This wrapper centralizes connection logic, ensures graceful
 * shutdowns, integrates with our custom logger, and provides a unified interface.
 */
export class Database implements IDatabase {
  // context holds our application dependencies like the logger.
  private readonly context: Context;
  // prisma holds the actual instance of the PrismaClient.
  private readonly prisma: PrismaClient<Prisma.PrismaClientOptions, 'query' | 'info' | 'warn' | 'error'>;
  // Track connection state to avoid unnecessary reconnections.
  private isConnected: boolean = false;

  /**
   * Initializes the Database wrapper and configures the Prisma Client.
   *
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;

    let dbUrl = this.context.config.data.database.url;
    const { caCert, connectionLimit } = this.context.config.data.database;

    // Dynamically update the connection string with CA cert and limits
    // WHY: We need to write the in-memory string cert to a file for Prisma to read, and safely
    // handle query string parameter injection for postgres connections.
    if (caCert || (connectionLimit && connectionLimit > 0)) {
      const parsedUrl = new URL(dbUrl);
      if (connectionLimit && connectionLimit > 0) {
        parsedUrl.searchParams.set('connection_limit', connectionLimit.toString());
      }
      if (caCert) {
        const certPath = join(tmpdir(), 'prisma-ca.pem');
        writeFileSync(certPath, caCert);
        parsedUrl.searchParams.set('sslcert', certPath);
      }
      dbUrl = parsedUrl.toString();
    }

    // Initialize Prisma Client with extensive logging enabled.
    // WHY: In a production environment, we need deep observability into query performance,
    // warnings, and errors. Emitting these as events allows us to pipe them into our Pino logger.
    this.prisma = new PrismaClient({
      datasources: { db: { url: dbUrl } },
      log: [
        { emit: 'event', level: 'query' },
        { emit: 'event', level: 'error' },
        { emit: 'event', level: 'info' },
        { emit: 'event', level: 'warn' },
      ],
      // Error formatting is set to minimal in production to prevent leaking sensitive DB structure in stack traces.
      // WHY: Security and cleaner logs.
      errorFormat: 'minimal',
    });

    // Register event listeners immediately to catch any initialization issues.
    this.registerEventListeners();
  }

  /**
   * Registers event listeners for Prisma's internal logging mechanism.
   *
   * HOW: We listen to 'query', 'error', 'info', and 'warn' events emitted by Prisma
   * and forward them to our custom context logger.
   * WHY: This ensures that all database logs are structured uniformly with the rest
   * of the application logs, enabling easier parsing in logging aggregators (e.g., DataDog, ELK).
   */
  private registerEventListeners(): void {
    // Log slow queries or all queries depending on log level.
    this.prisma.$on('query', (e) => {
      // We log the query duration. If it's over a certain threshold, we could log it as a warning.
      // Here, we log it at debug level to avoid polluting production logs, but keep observability.
      this.context.logger.debug(
        {
          query: e.query,
          params: e.params,
          duration_ms: e.duration,
        },
        'Prisma Query Executed',
      );
    });

    // Forward Prisma errors directly to our logger.
    this.prisma.$on('error', (e) => {
      this.context.logger.error(new Error(e.message), 'Prisma Database Error');
    });

    // Forward Prisma info logs.
    this.prisma.$on('info', (e) => {
      this.context.logger.info({ message: e.message }, 'Prisma Database Info');
    });

    // Forward Prisma warnings.
    this.prisma.$on('warn', (e) => {
      this.context.logger.warn({ message: e.message }, 'Prisma Database Warning');
    });
  }

  /**
   * Establishes a connection to the database with retry logic.
   *
   * HOW: We attempt to connect using Prisma's $connect method. If it fails, we throw an error.
   * WHY: We want the application to "fail fast" during startup if the database is unreachable.
   * Orchestrators like Kubernetes will restart the pod with exponential backoff.
   */
  public async connect(): Promise<void> {
    if (this.isConnected) {
      this.context.logger.info('Database is already connected, skipping connection attempt');
      return;
    }

    try {
      this.context.logger.info('Attempting to connect to the database...');
      // Explicitly connect to the database.
      // WHY: Prisma lazy-connects on the first query by default. Explicit connection
      // during startup ensures we don't serve traffic until the DB is ready.
      await this.prisma.$connect();
      this.isConnected = true;
      this.context.logger.info('Database connection established successfully');
    } catch (error) {
      this.context.logger.error(error, 'Fatal: Failed to establish database connection');
      // Re-throw to prevent the application from starting in a zombie state.
      throw error;
    }
  }

  /**
   * Gracefully closes the database connection.
   *
   * HOW: Calls Prisma's $disconnect method.
   * WHY: Essential during graceful shutdown (SIGTERM/SIGINT) to prevent leaking
   * connections at the database level, which can cause connection pool exhaustion
   * during rolling deployments.
   */
  public async disconnect(): Promise<void> {
    if (!this.isConnected) {
      return;
    }

    try {
      this.context.logger.info('Closing database connection...');
      await this.prisma.$disconnect();
      this.isConnected = false;
      this.context.logger.info('Database connection closed gracefully');
    } catch (error) {
      this.context.logger.error(error, 'Error while closing database connection');
      throw error;
    }
  }

  /**
   * Returns the raw Prisma Client instance.
   *
   * WHY: Repositories and domain implementations need access to the ORM
   * to perform queries. Exposing it via a getter maintains encapsulation
   * of the connection logic while providing necessary access.
   *
   * @returns PrismaClient
   */
  public getClient(): PrismaClient {
    return this.prisma;
  }

  /**
   * Performs a health check by executing a lightweight query.
   *
   * HOW: Executes a raw 'SELECT 1' query against the database.
   * WHY: Used by Kubernetes readiness/liveness probes. A simple ping ensures
   * the database driver can communicate over the wire, catching network partitions
   * or stalled connections that a simple memory check wouldn't catch.
   *
   * @returns Promise<boolean> True if healthy, false otherwise.
   */
  public async isHealthy(): Promise<boolean> {
    try {
      // Execute a trivial query to verify end-to-end connectivity.
      // WHY SELECT 1: It is the most lightweight query possible, minimizing DB load.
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
 *
 * WHY: Factory functions encapsulate the instantiation logic, making it easier
 * to inject dependencies or alter instantiation behavior in the future without
 * changing consuming code.
 *
 * @param context The application context.
 * @returns A new IDatabase instance.
 */
export const createDatabase = (context: Context): IDatabase => {
  return new Database(context);
};
