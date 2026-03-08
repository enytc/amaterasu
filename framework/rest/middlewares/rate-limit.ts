// Module imports
import { Context as RequestContext } from 'hono'; // Hono-specific context for managing HTTP lifecycle.
import { HTTPException } from 'hono/http-exception'; // Standard Hono exception for structured API errors (e.g., 429 Too Many Requests).
import pino from 'pino'; // Structured logging library used across the Amaterasu ecosystem.
import { RedisClientType } from 'redis'; // High-performance Redis client for distributed state management.

/**
 * RateLimitStore
 *
 * Interface defining the contract for rate limit persistence.
 * Allows decoupling the limiter logic from the underlying storage (Memory vs Redis).
 */
interface RateLimitStore {
  /**
   * Retrieves current usage.
   * WHY: Used for header calculation and liveness checks.
   */
  get(key: string): Promise<{ count: number; reset: number } | null>;

  /**
   * Atomic increment operation.
   * HOW: Must ensure that the count and the expiration (window) are managed consistently.
   */
  increment(key: string, windowMs: number): Promise<{ count: number; reset: number }>;
}

/**
 * RedisRateLimitStore
 *
 * A distributed implementation of RateLimitStore using Redis.
 *
 * HOW IT WORKS:
 * 1. Uses atomic INCR and TTL commands via a Redis transaction (multi).
 * 2. If the key is new (TTL is -1), it explicitly sets the window expiration.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Scalability:** Essential for Kubernetes environments where multiple stateless pods share the same user traffic.
 * 2. **Atomicity:** Using transactions prevents race conditions where a key is created but the TTL failed to set, leading to "infinite" limits.
 */
class RedisRateLimitStore implements RateLimitStore {
  constructor(
    private readonly client: RedisClientType,
    private readonly prefix: string = 'rl:',
  ) {}

  public async get(key: string): Promise<{ count: number; reset: number } | null> {
    const data = await this.client.get(`${this.prefix}${key}`);
    if (!data) return null;

    const count = parseInt(data, 10);
    const ttl = await this.client.ttl(`${this.prefix}${key}`);

    return {
      count,
      reset: Date.now() + ttl * 1000,
    };
  }

  public async increment(key: string, windowMs: number): Promise<{ count: number; reset: number }> {
    const redisKey = `${this.prefix}${key}`;

    // WHY: Multi-exec ensures that the update is atomic across the cluster.
    const multi = this.client.multi();
    multi.incr(redisKey);
    multi.ttl(redisKey);

    const results = await multi.exec();

    // HOW: Handle type conversion from Redis ReplyUnion to numeric values.
    const count = results[0] as unknown as number;
    let ttl = results[1] as unknown as number;

    // HOW: Handle new keys by assigning the window expiration. We use count === 1 to reduce redundant expire calls, falling back to ttl === -1.
    if (count === 1 || ttl === -1) {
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
 * MemoryRateLimitStore
 *
 * Local memory implementation of RateLimitStore.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Simplicity:** Zero setup required for local development and unit tests.
 * 2. **Performance:** Sub-millisecond performance due to zero network I/O.
 *
 * WARNING: Do NOT use in production cluster as state is not shared across Pods.
 */
class MemoryRateLimitStore implements RateLimitStore {
  private readonly store = new Map<string, { count: number; reset: number }>();
  private readonly cleanupInterval: NodeJS.Timeout;

  constructor() {
    // WHY: Prevent unbounded memory growth by periodically evicting expired IPs.
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, record] of this.store.entries()) {
        if (now > record.reset) {
          this.store.delete(key);
        }
      }
    }, 60000);
    this.cleanupInterval.unref(); // Ensure it doesn't prevent process from exiting
  }

  public async get(key: string): Promise<{ count: number; reset: number } | null> {
    const record = this.store.get(key);
    if (!record) return null;

    // HOW: Lazy expiration on access.
    if (Date.now() > record.reset) {
      this.store.delete(key);
      return null;
    }
    return record;
  }

  public async increment(key: string, windowMs: number): Promise<{ count: number; reset: number }> {
    const now = Date.now();
    let record = this.store.get(key);

    // HOW: Reset the counter if the window has passed or the key is new.
    if (!record || now > record.reset) {
      record = { count: 1, reset: now + windowMs };
    } else {
      record.count++;
    }

    this.store.set(key, record);
    return record;
  }
}

/**
 * RateLimitOptions
 */
export interface RateLimitOptions {
  windowMs: number; // Duration of the window in milliseconds (e.g., 15 minutes).
  max: number; // Maximum request threshold.
  client?: RedisClientType; // Configured Redis client for distributed enforcement.
  logger?: pino.Logger; // Optional logger instance for infrastructure errors.
  keyGenerator?: (c: RequestContext) => string; // Logic to derive unique user identifiers.
}

/**
 * rateLimiter
 *
 * High-performance middleware factory for request throttling.
 *
 * HOW IT WORKS:
 * 1. Resolves the storage engine (Redis if client is provided, else Memory).
 * 2. Generates a unique key (Forwarded-For IP by default).
 * 3. Increments the counter and injects metadata headers (X-RateLimit-*).
 * 4. Throws 429 structured error if threshold is breached.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Standards Compliance:** Uses standard headers to allow clients to self-regulate.
 * 2. **Fail-Open Strategy:** If Redis is down, we log and allow the request to proceed (Availability > Throttling).
 */
export const rateLimiter = (options: RateLimitOptions) => {
  const store = options.client ? new RedisRateLimitStore(options.client) : new MemoryRateLimitStore();

  return async (c: RequestContext, next: () => Promise<void>) => {
    // Identity resolution: prioritization of Trust-Proxied IP addresses.
    const key = options.keyGenerator ? options.keyGenerator(c) : c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

    try {
      const { count, reset } = await store.increment(key, options.windowMs);
      const now = Date.now();

      // Injection of metadata headers for client-side observability.
      c.header('X-RateLimit-Limit', String(options.max));
      c.header('X-RateLimit-Remaining', String(Math.max(0, options.max - count)));
      c.header('X-RateLimit-Reset', String(Math.ceil(reset / 1000)));

      if (count > options.max) {
        c.header('Retry-After', String(Math.ceil((reset - now) / 1000)));
        throw new HTTPException(429, { message: 'Too Many Requests' });
      }
    } catch (error) {
      if (error instanceof HTTPException) throw error;

      // Fail-Open: ensuring high availability even during infrastructure degradation.
      options.logger?.error({ error: (error as Error).message, key }, 'Rate limiter storage failure; failing open.');
    }

    await next();
  };
};
