/**
 * Upstash Redis client for KERIFEM DIGITAL VENTURES.
 *
 * Uses the HTTP-based `@upstash/redis` client, which works in serverless and
 * edge runtimes where TCP Redis is restricted. The client is created once and
 * reused; `Redis.fromEnv()` reads the two server-only environment variables
 * `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` automatically.
 *
 * This module is server-only: it must never be imported into client components
 * or shipped to the browser. Both env vars are server-side secrets and must not
 * use a `NEXT_PUBLIC_` prefix.
 */
import { Redis } from '@upstash/redis';

/**
 * Lazily created singleton. `Redis.fromEnv()` returns `null` when the
 * environment variables are not configured, so callers must handle a null
 * client (e.g. fail closed rather than crash).
 */
let client: Redis | null = null;

export function getRedis(): Redis | null {
  if (client) return client;
  client = Redis.fromEnv();
  return client;
}

/**
 * Convenience wrapper that returns the client or throws a clear error when
 * Upstash is not configured. Use this only where a hard failure is acceptable;
 * prefer `getRedis()` where a null return is a valid "unconfigured" state.
 */
export function requireRedis(): Redis {
  const redis = getRedis();
  if (!redis) {
    throw new Error(
      'Upstash Redis is not configured. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.',
    );
  }
  return redis;
}

export { Redis };
