import type { NextRequest } from 'next/server';
import redis from '@/lib/redis';

// Redis fixed windows with a bounded per-process fallback during outages.
const fallback = new Map<string, { count: number; expires: number }>();
let redisRetryAt = 0;
const incrementScript = `local count = redis.call('INCR', KEYS[1])
if count == 1 or redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}`;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
}

// Requires a private backend listener and a proxy that overwrites X-Real-IP.
export function clientIp(req: NextRequest): string {
  // Trust only the header nginx overwrites, never attacker-supplied XFF.
  return process.env.TRUST_PROXY === 'true'
    ? (req.headers.get('x-real-ip') || 'unknown').slice(0, 64)
    : 'unknown';
}

/**
 * Increment the counter for `key` and check it against `limit` per
 * `windowSeconds`. Returns whether the request is allowed plus metadata.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const redisKey = `ratelimit:${key}`;
  const now = Date.now();
  // Keep local counters warm even while Redis works, so an outage doesn't reset them.
  let local = fallback.get(redisKey);
  if (!local || local.expires <= now) {
    if (fallback.size >= 10000) {
      for (const [key, value] of fallback) if (value.expires <= now) fallback.delete(key);
      if (fallback.size >= 10000) return { allowed: false, remaining: 0, limit, retryAfterSeconds: 60 };
    }
    local = { count: 0, expires: now + windowSeconds * 1000 };
    fallback.set(redisKey, local);
  }
  local.count++;
  let count = local.count;
  let ttl = Math.ceil((local.expires - now) / 1000);
  if (now >= redisRetryAt) {
    try {
      const result = await redis.eval(incrementScript, 1, redisKey, windowSeconds) as [number, number];
      if (!Array.isArray(result) || result.length !== 2) throw new Error('Invalid limiter result');
      [count, ttl] = result;
    } catch {
      redisRetryAt = Date.now() + 10000;
      console.warn('[rateLimit] Redis unavailable; using per-process limits');
    }
  }
  const allowed = count <= limit;
  return { allowed, remaining: Math.max(0, limit - count), limit, retryAfterSeconds: allowed ? 0 : Math.max(1, ttl) };
}

/**
 * Convenience: rate limit a request by client IP for a given route bucket.
 * `bucket` namespaces the counter (e.g. 'login', 'places') so different routes
 * have independent limits.
 */
export async function rateLimitByIp(
  req: NextRequest,
  bucket: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  return rateLimit(`${bucket}:${clientIp(req)}`, limit, windowSeconds);
}
