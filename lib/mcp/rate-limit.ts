/**
 * Distributed rate limiting for the KERIFEM MCP endpoint.
 *
 * Fixed-window limiter backed by Upstash Redis (REST). The limiter is
 * fail-closed: when Upstash is not configured, unreachable, or returns an
 * error, the request is rejected instead of allowed.
 *
 * The Redis client is injected so tests can exercise the limiter with a local
 * mock without touching real credentials. Only the two server-only environment
 * variable names below are read; no secret values are ever logged.
 */
import { Redis } from '@upstash/redis';

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_REQUESTS = 60;

export type RateLimitDecision = {
  allowed: boolean;
  /** Remaining requests in the current window, never negative. */
  remaining: number;
  /** Unix timestamp in milliseconds when the window resets. */
  resetMs: number;
};

/** Minimal surface of the Upstash Redis client used by the limiter. */
export type RateLimitRedis = Pick<Redis, 'incr' | 'pexpire'>;

export type RateLimitClient = {
  check(identifier: string): Promise<RateLimitDecision>;
};

export function createUpstashClient(): RateLimitClient | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const redis = new Redis({ url, token });
  return {
    async check(identifier: string): Promise<RateLimitDecision> {
      const windowStart = Math.floor(Date.now() / RATE_LIMIT_WINDOW_MS);
      const key = `mcp:ratelimit:${identifier}:${windowStart}`;
      const count = (await redis.incr(key)) as number;
      if (count === 1) {
        await redis.pexpire(key, RATE_LIMIT_WINDOW_MS);
      }
      const allowed = count <= RATE_LIMIT_MAX_REQUESTS;
      return {
        allowed,
        remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - count),
        resetMs: (windowStart + 1) * RATE_LIMIT_WINDOW_MS,
      };
    },
  };
}

/**
 * Build a fixed-window limiter over any Redis-like client. Used by the route
 * and by tests (with a mock) so the exact production logic is exercised.
 */
export function createRateLimiter(redis: RateLimitRedis): RateLimitClient {
  return {
    async check(identifier: string): Promise<RateLimitDecision> {
      const windowStart = Math.floor(Date.now() / RATE_LIMIT_WINDOW_MS);
      const key = `mcp:ratelimit:${identifier}:${windowStart}`;
      const count = (await redis.incr(key)) as number;
      if (count === 1) {
        await redis.pexpire(key, RATE_LIMIT_WINDOW_MS);
      }
      const allowed = count <= RATE_LIMIT_MAX_REQUESTS;
      return {
        allowed,
        remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - count),
        resetMs: (windowStart + 1) * RATE_LIMIT_WINDOW_MS,
      };
    },
  };
}

/**
 * Resolve the limiter for a request. Returns `{ client: null }` when Upstash
 * is not configured — callers must treat that as fail-closed (reject).
 */
export function resolveRateLimiter(): {
  client: RateLimitClient | null;
  reason?: 'not_configured';
} {
  const client = createUpstashClient();
  if (!client) return { client: null, reason: 'not_configured' };
  return { client };
}
