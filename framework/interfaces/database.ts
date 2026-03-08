// Module imports
import { PrismaClient } from '@prisma/client'; // Import the Prisma Client to provide direct access to the generated ORM API for database interactions.

/**
 * IDatabase Interface
 *
 * Defines the abstraction layer for the primary SQL database (PostgreSQL/CockroachDB).
 *
 * HOW IT WORKS:
 * 1. It wraps the lifecycle of the Prisma Client, managing connection pools and disconnects.
 * 2. It provides a standardized method to retrieve the client and verify connectivity.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Graceful Management:** Centralizes connection/disconnection logic to avoid zombie connections or leaked pools during hot reloads or crashes.
 * 2. **Testability:** Allows for mocking the database layer in unit tests by implementing the interface without a real network connection.
 * 3. **Encapsulation:** Protects the rest of the application from direct dependency on the specific ORM instance until it's actually needed.
 */
export interface IDatabase {
  /**
   * Establishes the connection to the database.
   * WHY: Ensures the application is ready to handle persistent data before starting the API listeners.
   */
  connect(): Promise<void>;

  /**
   * Closes the connection to the database.
   * WHY: Mandatory for clean process exits to prevent lingering connections on the DB server side.
   */
  disconnect(): Promise<void>;

  /**
   * Returns the underlying Prisma Client instance.
   * WHY: Gives developers full access to the type-safe repository patterns provided by Prisma.
   */
  getClient(): PrismaClient;

  /**
   * Performs a connectivity check.
   * WHY: Essential for "Health Checks" used by orchestration platforms (e.g., Docker Swarm, K8s) to detect failing nodes.
   * @returns True if the database is reachable and responsive, false otherwise.
   */
  isHealthy(): Promise<boolean>;
}
