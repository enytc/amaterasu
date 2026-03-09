// Application imports
import { Context } from '@framework/interfaces/context'; // Import Context to access global shared state and configuration.
import { IDatabase } from '@framework/interfaces/database'; // Import the interface to ensure this implementation meets the system's contract.

// Module imports
import { Prisma, PrismaClient } from '@prisma/client'; // Import Prisma ORM primitives for type-safe database interaction.
import { writeFileSync } from 'fs'; // Required for writing the inline CA certificate to a physical file for Prisma.
import { tmpdir } from 'os'; // Used to find the system's temporary directory for secure storage of ephemeral certs.
import { join } from 'path'; // Path manipulation for file system operations.

/**
 * Database Class
 *
 * A production-grade wrapper around the Prisma ORM, designed for hyper-scale environments.
 * Manages connection pooling, SSL/TLS certificates, health checks, and lifecycle logging.
 *
 * HOW IT WORKS:
 * 1. Bootstraps the PrismaClient using dynamic connection strings.
 * 2. Writes certificates from environment variables into temporary files on-demand.
 * 3. Centralizes database event listening (queries, warnings, errors) and pipes them to Pino.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Encapsulation:** Protects domain logic from ORM-specific implementation details.
 * 2. **Cert Management:** AWS/CockroachDB/Aiven often provide certs as strings; this class handles the "file-on-disk" requirement of the underlying C libraries.
 * 3. **Observability:** Centralizes logging for all DB traffic, enabling easier performance monitoring and debugging.
 */
export class Database implements IDatabase {
  private readonly context: Context; // Reference to the app context.
  private readonly prisma: PrismaClient<Prisma.PrismaClientOptions, 'query' | 'info' | 'warn' | 'error'>; // Instrumented Prisma instance.
  private isConnected: boolean = false; // Internal tracking to prevent redundant connection attempts.

  /**
   * Initializes the Database and performs initial configuration.
   *
   * @param context The application context.
   */
  constructor(context: Context) {
    this.context = context;

    let dbUrl = this.context.config.data.database.url;
    const { caCert, connectionLimit } = this.context.config.data.database;

    // Certificates and Pooling Strategy:
    // If a CA cert is provided (e.g., for CockroachDB Cloud), we must write it to disk.
    // WHY: Prisma/Rust driver requires a file path for 'sslcert' in the connection string.
    if (caCert || (connectionLimit && connectionLimit > 0)) {
      const parsedUrl = new URL(dbUrl);

      // Apply connection limit provided via environment.
      if (connectionLimit && connectionLimit > 0) {
        parsedUrl.searchParams.set('connection_limit', connectionLimit.toString());
      }

      // Handle SSL certificate storage.
      if (caCert) {
        const certPath = join(tmpdir(), 'prisma-ca.pem');
        writeFileSync(certPath, caCert);
        parsedUrl.searchParams.set('sslcert', certPath);
      }
      dbUrl = parsedUrl.toString();
    }

    // Instantiate PrismaClient with explicit log emitters.
    // WHY: By emitting events, we can process them with our own Pino instance for structured aggregation.
    this.prisma = new PrismaClient({
      datasources: { db: { url: dbUrl } },
      log: [
        { emit: 'event', level: 'query' },
        { emit: 'event', level: 'error' },
        { emit: 'event', level: 'info' },
        { emit: 'event', level: 'warn' },
      ],
      // Security: Minimal error formatting prevents leaking schema internals in public responses.
      errorFormat: 'minimal',
    });

    // Startup listeners.
    this.registerEventListeners();
  }

  /**
   * Registers listeners for Prisma-level lifecycle events.
   *
   * HOW: Subscribes to internal emitters and routes them to the application logger.
   * WHY: Ensures DB-level warnings and errors are identifiable in the centralized logging stream.
   */
  private registerEventListeners(): void {
    // Log all queries.
    this.prisma.$on('query', (e) => {
      // DEBUG: Log the full query and its latency for performance analysis.
      this.context.logger.debug(
        {
          query: e.query,
          params: e.params,
          duration_ms: e.duration,
        },
        'Prisma Query Executed',
      );
    });

    // Forward errors.
    this.prisma.$on('error', (e) => {
      this.context.logger.error({ err: new Error(e.message) }, 'Prisma Database Error');
    });

    // Forward info.
    this.prisma.$on('info', (e) => {
      this.context.logger.info({ message: e.message }, 'Prisma Database Info');
    });

    // Forward warnings.
    this.prisma.$on('warn', (e) => {
      this.context.logger.warn({ message: e.message }, 'Prisma Database Warning');
    });
  }

  /**
   * Establishes the real TCP connection to the database.
   *
   * WHY: Prisma uses lazy-loading for connections. We explicitly connect during startup
   * to ensure the service is ready before reporting "Healthy" to the orchestrator.
   */
  public async connect(): Promise<void> {
    if (this.isConnected) {
      this.context.logger.info('Database is already connected, skipping connection attempt');
      return;
    }

    try {
      this.context.logger.info('Attempting to connect to the database...');
      await this.prisma.$connect();
      this.isConnected = true;
      this.context.logger.info('Database connection established successfully');
    } catch (error) {
      // FAIL-FAST: Prevent the service from starting if the DB is unreachable.
      this.context.logger.error({ err: error }, 'Fatal: Failed to establish database connection');
      throw error;
    }
  }

  /**
   * Gracefully shuts down the database client.
   *
   * WHY: Essential during SIGTERM to prevent orphan connections and allows the DB server to clean up pooled resources.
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
      this.context.logger.error({ err: error }, 'Error while closing database connection');
      throw error;
    }
  }

  /**
   * Returns the underlying PrismaClient instance.
   *
   * WHY: Allows domain repositories to perform type-safe queries while this class manages the lifecycle.
   */
  public getClient(): PrismaClient {
    return this.prisma;
  }

  /**
   * Executes a lightweight health check.
   *
   * HOW: Performs a raw 'SELECT 1' via the database driver.
   * WHY: Validates end-to-end connectivity including network path and database availability.
   *
   * @returns {Promise<boolean>}
   */
  public async isHealthy(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.context.logger.error({ err: error }, 'Database health check failed');
      return false;
    }
  }
}

/**
 * createDatabase Factory
 *
 * Instantiates the Database wrapper with context injection.
 *
 * @param context The application context.
 * @returns A new IDatabase instance.
 */
export const createDatabase = (context: Context): IDatabase => {
  return new Database(context);
};
