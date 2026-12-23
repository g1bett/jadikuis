import { NextResponse, type NextRequest } from 'next/server';

export interface RateLimitConfig {
  /** Maximum number of allowed requests in the time window. */
  limit: number;
  /** Time window in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const memoryStore = new Map<string, MemoryBucket>();
const MAX_MEMORY_ENTRIES = 10_000;

function pruneMemoryStore(now: number): void {
  if (memoryStore.size < MAX_MEMORY_ENTRIES) return;
  for (const [k, bucket] of memoryStore) {
    if (bucket.resetAt <= now) {
      memoryStore.delete(k);
    }
  }
  // If still oversized, drop oldest entries
  if (memoryStore.size >= MAX_MEMORY_ENTRIES) {
    let toRemove = Math.floor(MAX_MEMORY_ENTRIES * 0.25);
    for (const k of memoryStore.keys()) {
      memoryStore.delete(k);
      toRemove -= 1;
      if (toRemove <= 0) break;
    }
  }
}

function checkMemoryRateLimit(
  key: string,
  config: RateLimitConfig
): RateLimitResult {
  const now = Date.now();
  pruneMemoryStore(now);

  const existing = memoryStore.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + config.windowMs;
    memoryStore.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      limit: config.limit,
      remaining: Math.max(0, config.limit - 1),
      retryAfterSeconds: Math.ceil(config.windowMs / 1000),
    };
  }

  existing.count += 1;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((existing.resetAt - now) / 1000)
  );
  const allowed = existing.count <= config.limit;

  return {
    allowed,
    limit: config.limit,
    remaining: Math.max(0, config.limit - existing.count),
    retryAfterSeconds,
  };
}

/**
 * Distributed fixed-window counter backed by Upstash Redis REST API when configured.
 * Returns null if Upstash is unavailable so caller seamlessly falls back to in-memory.
 */
async function checkUpstashRateLimit(
  key: string,
  config: RateLimitConfig
): Promise<RateLimitResult | null> {
  const baseUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!baseUrl || !token) return null;

  const windowSec = Math.max(1, Math.ceil(config.windowMs / 1000));
  const redisKey = `rl:${key}:${Math.floor(Date.now() / config.windowMs)}`;

  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['EXPIRE', redisKey, String(windowSec), 'NX'],
        ['TTL', redisKey],
      ]),
      signal: AbortSignal.timeout(2500),
    });

    if (!res.ok) return null;
    const json = (await res.json()) as Array<{ result?: unknown }>;
    const count = Number(json?.[0]?.result);
    const ttl = Number(json?.[2]?.result);
    if (!Number.isFinite(count)) return null;

    const retryAfterSeconds =
      Number.isFinite(ttl) && ttl > 0 ? ttl : windowSec;

    return {
      allowed: count <= config.limit,
      limit: config.limit,
      remaining: Math.max(0, config.limit - count),
      retryAfterSeconds,
    };
  } catch {
    return null;
  }
}

export async function checkRateLimit(
  key: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const upstash = await checkUpstashRateLimit(key, config);
  if (upstash) return upstash;
  return checkMemoryRateLimit(key, config);
}

function sanitizeIpCandidate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(',')[0]?.trim();
  if (!first) return null;
  const cleaned = first.replace(/[^a-zA-Z0-9.:%_]/g, '').slice(0, 64);
  return cleaned || null;
}

export function getClientIp(request: NextRequest): string {
  // Prefer platform-set edge headers that cannot be spoofed by end-users
  const platformIp =
    sanitizeIpCandidate(request.headers.get('x-vercel-forwarded-for')) ||
    sanitizeIpCandidate(request.headers.get('cf-connecting-ip')) ||
    sanitizeIpCandidate(request.headers.get('x-real-ip')) ||
    sanitizeIpCandidate(request.headers.get('x-forwarded-for'));

  return platformIp ?? 'unknown';
}

export function rateLimitErrorResponse(
  result: RateLimitResult,
  message = 'Terlalu banyak permintaan. Silakan tunggu beberapa saat lalu coba lagi.'
): NextResponse {
  return NextResponse.json(
    {
      error: message,
      retryAfterSeconds: result.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(result.retryAfterSeconds),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': String(result.remaining),
      },
    }
  );
}

/** Exposed strictly for unit testing. */
export function resetMemoryRateLimiterForTests(): void {
  memoryStore.clear();
}
