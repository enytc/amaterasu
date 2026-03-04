// Module imports
import { RedisClientType } from 'redis'; // Type definition from node-redis

/**
 * IMemoryDatabase Interface
 *
 * Abstraction for the in-memory data store (Redis/DragonflyDB).
 * Defines operations for connection management, simple key-value storage (HashSets),
 * expiration, and locking primitives.
 */
export interface IMemoryDatabase {
  /**
   * Establishes the connection to the Redis server.
   */
  connect(): Promise<void>;

  /**
   * Closes the connection.
   */
  disconnect(): Promise<void>;

  /**
   * Performs a health check (PING).
   */
  isHealthy(): Promise<boolean>;

  /**
   * Returns the underlying Redis client instance.
   * Allows access to advanced Redis commands not covered by this interface.
   */
  getConnection(): RedisClientType;

  /**
   * Creates or overwrites a Hash set.
   * @param key The key identifier.
   * @param data The object to store.
   * @param expirationInSeconds Optional TTL.
   */
  createHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void>;

  /**
   * Updates specific fields in an existing Hash set.
   * @param key The key identifier.
   * @param data The fields to update.
   * @param expirationInSeconds Optional TTL update.
   */
  updateHashSet(key: string, data: Record<string, string>, expirationInSeconds?: number): Promise<void>;

  /**
   * Retrieves the entire Hash object.
   * @param key The key identifier.
   * @returns The object or null if not found.
   */
  getHashSet(key: string): Promise<Record<string, string> | null>;

  /**
   * Deletes a key.
   */
  deleteHashSet(key: string): Promise<void>;

  /**
   * Sets an expiration time on a key.
   */
  setExpiration(key: string, expirationInSeconds: number): Promise<void>;

  /**
   * Checks if a key exists.
   */
  exists(key: string): Promise<boolean>;

  /**
   * Efficiently checks if a specific field in a Hash has a specific value.
   * Useful for status checks without retrieving the full object payload.
   * @param key The hash key.
   * @param property The field name.
   * @param value The value to compare against.
   */
  hashSetHasProperty(key: string, property: string, value: string): Promise<boolean>;

  /**
   * Atomic operation to create a hash set only if the status property is not 'processed'.
   * Uses Lua scripting for atomicity to prevent race conditions in distributed environments.
   * @param key The key identifier.
   * @param data The object to store.
   * @param expirationInSeconds TTL in seconds.
   * @returns True if the set was created/updated, False if it was already 'processed'.
   */
  createHashSetIfNotProcessed(key: string, data: Record<string, string>, expirationInSeconds: number): Promise<boolean>;
}
