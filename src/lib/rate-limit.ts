import { NextResponse } from "next/server";

export interface RateLimitConfig {
  /** Logical bucket name (e.g., "billing:checkout") */
  bucket: string;
  /** Unique subject key (e.g., userId or IP) */
  key: string;
  /** Maximum requests allowed within windowMs */
  limit: number;
  /** Sliding window size in milliseconds */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
}

const GLOBAL_STORE_KEY = "__voltgpu_rate_limit_store__";
const MAX_STORE_KEYS = 5000;

function getStore(): Map<string, number[]> {
  const g = globalThis as unknown as Record<string, Map<string, number[]> | undefined>;
  if (!g[GLOBAL_STORE_KEY]) {
    g[GLOBAL_STORE_KEY] = new Map<string, number[]>();
  }
  return g[GLOBAL_STORE_KEY]!;
}

/**
 * In-memory sliding-window rate limiter.
 * Suitable for single-instance / warm serverless protection against rapid abuse.
 */
export function checkRateLimit(config: RateLimitConfig): RateLimitResult {
  const store = getStore();
  const now = Date.now();
  const windowStart = now - config.windowMs;
  const fullKey = `${config.bucket}:${config.key}`;

  // Periodic bounded cleanup to prevent unbounded memory growth
  if (store.size > MAX_STORE_KEYS) {
    for (const [k, timestamps] of store.entries()) {
      const fresh = timestamps.filter((t) => t > windowStart);
      if (fresh.length === 0) {
        store.delete(k);
      } else {
        store.set(k, fresh);
      }
    }
  }

  const existing = store.get(fullKey) || [];
  const recent = existing.filter((t) => t > windowStart);

  if (recent.length >= config.limit) {
    const oldest = recent[0] ?? now;
    const resetAtMs = oldest + config.windowMs;
    const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
    store.set(fullKey, recent);
    return {
      allowed: false,
      limit: config.limit,
      remaining: 0,
      resetAtMs,
      retryAfterSec,
    };
  }

  recent.push(now);
  store.set(fullKey, recent);

  const oldest = recent[0] ?? now;
  const resetAtMs = oldest + config.windowMs;
  return {
    allowed: true,
    limit: config.limit,
    remaining: Math.max(0, config.limit - recent.length),
    resetAtMs,
    retryAfterSec: 0,
  };
}

export function createRateLimitResponse(
  result: RateLimitResult,
  message = "Too many requests. Please wait a moment and try again."
) {
  return NextResponse.json(
    { error: message },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSec),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAtMs / 1000)),
      },
    }
  );
}
