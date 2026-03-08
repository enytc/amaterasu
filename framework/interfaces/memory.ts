// Module imports
import { RedisClientType } from 'redis'; // Import the type definition from node-redis to ensure type-safe interaction with the underlying driver.

/**
 * IMemoryDatabase Interface
 *
 * Defines the contract for the high-speed in-memory data store (Redis or compatible clones like DragonflyDB).
 *
 * HOW IT WORKS:
 * 1. It abstracts common Redis patterns (HashSets, TTLs, distributed locks) into a clean, promisified API.
 * 2. It manages the connection lifecycle independently from the business logic.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Standardization:** While Redis has hundreds of commands, this interface enforces use of a subset that aligns with the ecosystem's architecture (preferring Hashes over flat keys).
 * 2. **Scalability:** By abstracting the client, we can easily add logic for connection pooling, sentinel support, or cluster redirection in one place.
 * 3. **Atomicity:** Includes complex operations (like Lua scripts) to handle common distributed system challenges like idempotency without race conditions.
 */
export interface IMemoryDatabase {
  /**
   * Establishes the TCP/TLS connection to the Redis cluster.
   * WHY: Prepares the client for operation during the application's boot sequence.
   */
  connect(): Promise<void>;

  /**
   * Gracefully closes the connection to the server.
   * WHY: Prevents client leaks and ensures that the server can recycle resources immediately upon node shutdown.
   */
  disconnect(): Promise<void>;

  /**
   * Performs a heartbeat check using the gRPC PING command.
   * WHY: Used by health monitoring systems to ensure the cache layer is responsive.
   * @returns True if Redis responds, false otherwise.
   */
  isHealthy(): Promise<boolean>;

  /**
   * Returns the raw, underlying node-redis client instance.
   * WHY: Provides an "escape hatch" for developers needing advanced Redis features (pubsub, streams, etc.) not covered by the abstraction.
   */
  getConnection(): RedisClientType;

  /**
   * Creates or overwrites a Redis Hash set (HSET).
   * WHY: Preferred over simple SET because it allows grouping related data fields under a single key.
   * @param key The primary identifier for the hash.
   * @param data The object where keys map to hash fields and values to hash values.
   * @param expirationInSeconds Optional Time-To-Live (TTL) for the key.
   */
  createHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void>;

  /**
   * Updates only specific fields within an existing Hash set.
   * WHY: Allows partial updates to cached objects without the overhead of reading and re-writing the entire object.
   * @param key The primary identifier for the hash.
   * @param data The subset of fields to be updated.
   * @param expirationInSeconds Optional update to the key's TTL.
   */
  updateHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void>;

  /**
   * Retrieves all fields and values from a Redis Hash (HGETALL).
   * WHY: Provides a specialized way to fetch complex objects from the cache in a single operation.
   * @param key The primary identifier for the hash.
   * @returns The deserialized object or null if the key does not exist.
   */
  getHashSet(key: string): Promise<Record<string, string> | null>;

  /**
   * Removes a key from the memory store.
   * WHY: Essential for manual cache invalidation.
   * @param key The key identifier to be deleted.
   */
  deleteHashSet(key: string): Promise<void>;

  /**
   * Explicitly sets a Time-To-Live (TTL) on a key.
   * WHY: Crucial for automatic cleanup of transient data and memory management.
   * @param key The key identifier.
   * @param expirationInSeconds Seconds until the key is automatically purged.
   */
  setExpiration(key: string, expirationInSeconds: number): Promise<void>;

  /**
   * Checks for the existence of a key in the store.
   * WHY: Simple, low-cost check before performing more expensive operations.
   */
  exists(key: string): Promise<boolean>;

  /**
   * Efficiently checks if a specific field within a Hash contains a specific value (HGET + Compare).
   * WHY: Useful for checking business states (e.g., "is status == 'completed'") without pulling the whole payload to the app server.
   * @param key The hash key.
   * @param property The field name within the hash.
   * @param value The value string to compare against.
   */
  hashSetHasProperty(key: string, property: string, value: string): Promise<boolean>;

  /**
   * ATOMIC: Creates a hash set only if the 'status' property is not already set to 'processed'.
   *
   * HOW IT WORKS:
   * This method executes a server-side Lua script to ensure that the check-and-set operation is completely atomic.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * 1. **Distributed Idempotency:** Critical for Kafka consumers to ensure that even if a message is received twice, it's only "processed" once.
   * 2. **Race Condition Prevention:** By doing the check on the Redis server, we prevent two app nodes from both thinking they have the lock simultaneously.
   *
   * @param key The key identifier.
   * @param data The object to store if the check passes.
   * @param expirationInSeconds TTL for the newly created key.
   * @returns True if the key was created (meaning it wasn't processed yet), False otherwise.
   */
  createHashSetIfNotProcessed(key: string, data: Record<string, string>, expirationInSeconds: number): Promise<boolean>;
}
