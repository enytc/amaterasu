// Module imports
import { PrismaClient } from '@prisma/client';

/**
 * IDatabase Interface
 *
 * Abstraction layer for the primary SQL database (Prisma).
 * Allows for mocking the database layer in tests or swapping the implementation details.
 */
export interface IDatabase {
  /**
   * Establishes the connection to the database.
   * Should be called during application startup.
   */
  connect(): Promise<void>;

  /**
   * Closes the connection to the database.
   * Should be called during graceful shutdown.
   */
  disconnect(): Promise<void>;

  /**
   * Returns the underlying Prisma Client instance.
   * This provides access to the full ORM capabilities.
   */
  getClient(): PrismaClient;

  /**
   * Performs a connectivity check.
   * @returns True if the database is reachable, false otherwise.
   */
  isHealthy(): Promise<boolean>;
}
