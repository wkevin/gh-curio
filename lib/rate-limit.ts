/**
 * IF-07-05 — generic in-memory token-bucket rate limiter.
 *
 * Protects the write-ish API endpoints (`/api/admin/*`, `/api/repos/*`) and
 * the admin login POST from high-frequency abuse. This is DISTINCT from
 * `lib/admin-token.ts`'s brute-force guard (that one is login-specific and
 * counts failed attempts; this one throttles request RATE regardless of
 * success).
 *
 * ## Design
 *
 *   - **Token bucket per (ip, tier)**: each key holds `{ tokens, last }`.
 *     Tokens refill continuously at `refillPerMs`, capped at `capacity`
 *     (which doubles as the burst allowance). A request consumes one token;
 *     when the bucket is empty the request is denied with a `Retry-After`.
 *   - **Pure + Edge-safe**: no `node:*` imports, no timers — everything is
 *     computed from `now`. This is important because it runs inside the
 *     Next.js Edge middleware. The store is a plain `Map` (process-local;
 *     single-replica `next start` / `next dev`, no Redis — see DA-12).
 *   - **Bounded memory**: the Map is capped at {@link MAX_ENTRIES}; on
 *     overflow the least-recently-touched key is evicted (Map keeps
 *     insertion order, and we re-insert on every touch → oldest is first).
 */

/** One rate-limit tier's config. `capacity` is the burst size; `refillPerMs`
 *  is tokens regenerated per millisecond. */
export interface BucketConfig {
  capacity: number;
  refillPerMs: number;
}

/** Helper to express a tier as "N requests per `windowMs`". */
function perWindow(n: number, windowMs: number): BucketConfig {
  return { capacity: n, refillPerMs: n / windowMs };
}

const MINUTE = 60_000;

/**
 * The three tiers from the IF-07-05 spec:
 *   - `login`      — 5 requests / 5 min (matches IF-07-02's brute-force window)
 *   - `adminWrite` — 30 / min (admin API mutations)
 *   - `reposWrite` — 10 / min (repo REST writes)
 */
export const RATE_TIERS = {
  login: perWindow(5, 5 * MINUTE),
  adminWrite: perWindow(30, MINUTE),
  reposWrite: perWindow(10, MINUTE),
} as const satisfies Record<string, BucketConfig>;

export type RateTierName = keyof typeof RATE_TIERS;

/** Max distinct (ip, tier) buckets held in memory before LRU eviction. */
export const MAX_ENTRIES = 5000;

interface BucketEntry {
  tokens: number;
  last: number;
}

/** Process-local default store. Tests pass their own Map for isolation. */
const defaultStore = new Map<string, BucketEntry>();

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until at least one token is available (0 when allowed). */
  retryAfterSeconds: number;
  /** Whole tokens left after this call. */
  remaining: number;
}

/**
 * Consume one token for `key` under `config`. Pure w.r.t. `now` + `store`
 * (both injectable for deterministic tests). Mutates `store` in place.
 */
export function checkRateLimit(
  key: string,
  config: BucketConfig,
  now: number = Date.now(),
  store: Map<string, BucketEntry> = defaultStore,
): RateLimitResult {
  const existing = store.get(key);
  const entry: BucketEntry = existing
    ? {
        tokens: Math.min(config.capacity, existing.tokens + (now - existing.last) * config.refillPerMs),
        last: now,
      }
    : { tokens: config.capacity, last: now };

  let allowed: boolean;
  let retryAfterSeconds = 0;
  if (entry.tokens >= 1) {
    entry.tokens -= 1;
    allowed = true;
  } else {
    allowed = false;
    const msUntilOneToken = (1 - entry.tokens) / config.refillPerMs;
    retryAfterSeconds = Math.max(1, Math.ceil(msUntilOneToken / 1000));
  }

  // Re-insert at the tail so the Map's first key stays the least-recently
  // touched. Evict the oldest when we would exceed the cap.
  store.delete(key);
  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
  }
  store.set(key, entry);

  return { allowed, retryAfterSeconds, remaining: Math.floor(entry.tokens) };
}

/** Clear the default store. Test-only helper. */
export function _resetRateLimit(): void {
  defaultStore.clear();
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Decide which tier (if any) applies to a request. Reads (GET/HEAD/OPTIONS)
 * are never limited — only writes. Returns `null` when the request is not
 * subject to rate limiting.
 */
export function pickTier(
  pathname: string,
  method: string,
): { name: RateTierName; config: BucketConfig } | null {
  const m = method.toUpperCase();
  // The login POST is throttled even though it's the auth entry point — it's
  // the classic abuse target. (IF-07-02's brute-force guard still runs too.)
  if (pathname === '/api/admin/login' && m === 'POST') {
    return { name: 'login', config: RATE_TIERS.login };
  }
  if (!WRITE_METHODS.has(m)) return null;
  if (pathname.startsWith('/api/admin/')) {
    return { name: 'adminWrite', config: RATE_TIERS.adminWrite };
  }
  if (pathname === '/api/repos' || pathname.startsWith('/api/repos/')) {
    return { name: 'reposWrite', config: RATE_TIERS.reposWrite };
  }
  return null;
}
