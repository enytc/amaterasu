// Module imports
import { RedisClientType } from 'redis'; // Redis client type for distributed storage.
import { Context as RequestContext } from 'hono'; // Hono context.
import { HTTPException } from 'hono/http-exception'; // Hono error handling.

/**
 * Interface defining the contract for rate limit storage backends.
 * Allows swapping between Memory (dev/fallback) and Redis (prod).
 */
interface RateLimitStore {
  /**
   * Retrieves the current usage for a key.
   */
  get(key: string): Promise<{ count: number; reset: number } | null>;

  /**
   * Increments the usage count for a key.
   * Should implicitly handle initialization and TTL setting if the key is new.
   */
  increment(key: string, windowMs: number): Promise<{ count: number; reset: number }>;
}

/**
 * Distributed Rate Limiting Store using Redis.
 *
 * HOW IT WORKS:
 * Uses Redis keys to store request counts.
 * Uses atomic operations (INCR) to ensure accuracy in concurrent environments.
 * Sets a TTL on the first write to automatically expire the window.
 *
 * WHY REDIS?
 * In a Kubernetes cluster with multiple replicas, local memory limiting is ineffective
 * because traffic is load-balanced. A user could hit Pod A 100 times and Pod B 100 times.
 * Redis provides a centralized counter for global enforcement.
 */
class RedisRateLimitStore implements RateLimitStore {
  constructor(
    private client: RedisClientType,
    private prefix: string = 'rl:',
  ) {}

  async get(key: string): Promise<{ count: number; reset: number } | null> {
    const data = await this.client.get(`${this.prefix}${key}`);
    if (!data) return null;

    const count = parseInt(data, 10);
    const ttl = await this.client.ttl(`${this.prefix}${key}`);

    return {
      count,
      reset: Date.now() + ttl * 1000,
    };
  }

  async increment(key: string, windowMs: number): Promise<{ count: number; reset: number }> {
    const redisKey = `${this.prefix}${key}`;

    // Atomic Multi-exec (Transaction) to ensure count increment and TTL set happen together.
    const multi = this.client.multi();
    multi.incr(redisKey);
    multi.ttl(redisKey);

    const results = await multi.exec();
    // Use type assertions as multi.exec() returns generic types
    const count = results[0] as unknown as number;
    let ttl = results[1] as unknown as number;

    // If TTL is -1 (persistence) or it's a new key (just created by INCR), set the expiration.
    // Note: INCR on a non-existent key creates it with value 1 but NO TTL.
    if (ttl === -1) {
      await this.client.expire(redisKey, Math.ceil(windowMs / 1000));
      ttl = Math.ceil(windowMs / 1000);
    }

    return {
      count,
      reset: Date.now() + ttl * 1000,
    };
  }
}

/**
 * In-Memory Rate Limit Store.
 *
 * HOW IT WORKS:
 * Uses a simple JavaScript Map.
 *
 * USE CASE:
 * - Local development.
 * - Unit tests.
 * - Fallback if Redis configuration is missing.
 */
class MemoryRateLimitStore implements RateLimitStore {
  private store = new Map<string, { count: number; reset: number }>();

  async get(key: string): Promise<{ count: number; reset: number } | null> {
    const record = this.store.get(key);
    if (!record) return null;

    // Lazy expiration
    if (Date.now() > record.reset) {
      this.store.delete(key);
      return null;
    }
    return record;
  }

  async increment(key: string, windowMs: number): Promise<{ count: number; reset: number }> {
    const now = Date.now();
    let record = this.store.get(key);

    // Reset if expired or new
    if (!record || now > record.reset) {
      record = { count: 1, reset: now + windowMs };
    } else {
      record.count++;
    }

    this.store.set(key, record);
    return record;
  }
}

export interface RateLimitOptions {
  windowMs: number; // Time window in milliseconds.
  max: number; // Maximum requests per window.
  client?: RedisClientType; // Optional Redis client.
  keyGenerator?: (c: RequestContext) => string; // Custom logic to identify users (IP, Token).
}

/**
 * Rate Limiter Middleware Factory for Hono.
 *
 * Returns a middleware function that enforces the limit using the configured store.
 * Adds standard RateLimit headers (X-RateLimit-Limit, Remaining, Reset) to responses.
 *
 * @param options Configuration options.
 */
export const rateLimiter = (options: RateLimitOptions) => {
  const store = options.client ? new RedisRateLimitStore(options.client) : new MemoryRateLimitStore();

  return async (c: RequestContext, next: () => Promise<void>) => {
    // Determine user identity (IP address by default)
    const key = options.keyGenerator ? options.keyGenerator(c) : c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

    try {
      const { count, reset } = await store.increment(key, options.windowMs);
      const now = Date.now();

      // Set standard RateLimit headers
      c.header('X-RateLimit-Limit', String(options.max));
      c.header('X-RateLimit-Remaining', String(Math.max(0, options.max - count)));
      c.header('X-RateLimit-Reset', String(Math.ceil(reset / 1000)));

      if (count > options.max) {
        c.header('Retry-After', String(Math.ceil((reset - now) / 1000)));
        throw new HTTPException(429, { message: 'Too Many Requests' });
      }
    } catch (error) {
      // Re-throw 429s as proper HTTP exceptions
      if (error instanceof HTTPException) throw error;

      // Fail-open strategy: If Redis fails, log error but allow request.
      // Better to allow traffic than to block everyone due to infra failure.
      console.error('Rate limiter store error:', error);
    }

    await next();
  };
};
