/**
 * M13-T2 — Node-runtime twin of the admin-token library.
 *
 * Mirrors `lib/admin-token-edge.ts` but uses `node:crypto` instead of
 * Web Crypto so server-side route handlers and Server Actions can
 * verify / mint cookies synchronously without an extra round trip.
 * Runtime-agnostic primitives (cookie format, max-age, parser, path
 * classifier) live in `lib/admin-shared.ts` so both this file and the
 * Edge twin can share a single source of truth.
 *
 * The structure mirrors the task spec exactly:
 *
 *   - `getAdminToken()` reads `process.env.CURIO_ADMIN_TOKEN`.
 *   - `tokensMatch()` compares user-presented token against the env
 *     value in constant time.
 *   - `signTimestamp()` / `verifySignature()` HMAC-SHA-256 the cookie
 *     payload (`<unix-ms>.<hex>`).
 *   - `buildCookieValue()` / `parseCookieValue()` / `verifyCookieValue()`
 *     are the cookie round-trip used by `/api/admin/login` (mint)
 *     and by the Edge middleware (verify, via the Edge twin).
 *   - The brute-force guard is a process-local `Map<ip, record>` —
 *     bumped on each failed attempt and reset on success.
 */
import crypto from 'node:crypto';
import {
  ADMIN_COOKIE_NAME,
  ADMIN_TOKEN_ENV,
  COOKIE_MAX_AGE_MS,
  AdminCooldownError,
  isAdminPath,
  parseCookieValue,
  type AdminDecision,
  type AllowAdmin,
  type RedirectAdmin,
} from './admin-shared';

// Re-export the shared surface so existing consumers that import
// from `admin-token` keep working unchanged.
export {
  ADMIN_COOKIE_NAME,
  ADMIN_TOKEN_ENV,
  COOKIE_MAX_AGE_MS,
  AdminCooldownError,
  parseCookieValue,
};
export type { AdminDecision, AllowAdmin, RedirectAdmin };

/* ────────────────────────────────────────────────────────────────────────── */
/*  Brute-force guard                                                         */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Brute-force thresholds. Tuned for a single-user, single-process app:
 * 5 wrong attempts in a 5-minute window → 15-minute cool-down.
 *
 * The map is process-local. For a real auth system this would live in
 * a shared store; for M13-T2 a single Node process is the threat
 * boundary.
 */
const BRUTE_FORCE_LIMIT = 5;
const BRUTE_FORCE_WINDOW_MS = 5 * 60 * 1000;
const BRUTE_FORCE_COOLDOWN_MS = 15 * 60 * 1000;

interface BruteForceRecord {
  /** Consecutive failures inside the rolling window. */
  failures: number;
  /** MS timestamp of the first failure in the current window. */
  firstFailAt: number;
  /** MS timestamp until which attempts are rejected. Set when cooldown trips. */
  lockedUntil?: number;
}

/**
 * Process-local brute-force state. Keyed on the source IP from the
 * request headers. Pure data — the Map is exposed only via
 * `resetBruteForceStateForTests()` for the unit suite.
 */
const bruteForceMap = new Map<string, BruteForceRecord>();

/**
 * Inspect the brute-force state for `ip`. If a cool-down is active and
 * not yet expired, throws `AdminCooldownError`. Otherwise returns
 * silently. The `AdminCooldownError.remainingMs` carries the remaining
 * cool-down duration for clients that want a countdown.
 */
export function checkBruteForce(ip: string): void {
  const rec = bruteForceMap.get(ip);
  if (!rec) return;
  const now = Date.now();
  if (rec.lockedUntil && rec.lockedUntil > now) {
    throw new AdminCooldownError(rec.lockedUntil - now);
  }
  if (rec.lockedUntil && rec.lockedUntil <= now) {
    // Cool-down elapsed — drop the record so the next failure starts fresh.
    bruteForceMap.delete(ip);
  }
}

/**
 * Register a failed attempt for `ip`. If the rolling-window threshold
 * is crossed, flips the record into cool-down. The returned record
 * lets callers inspect `lockedUntil` for the "this attempt tipped us
 * over" branch.
 */
export function recordBruteForceFailure(ip: string): BruteForceRecord {
  const now = Date.now();
  const existing = bruteForceMap.get(ip);
  let rec: BruteForceRecord;

  if (
    !existing ||
    (existing.lockedUntil === undefined && now - existing.firstFailAt > BRUTE_FORCE_WINDOW_MS)
  ) {
    // Either first-ever failure OR the previous window expired —
    // start a fresh window so a slow attacker can't stretch their 5
    // attempts across hours.
    rec = { failures: 1, firstFailAt: now };
  } else {
    rec = {
      failures: existing.failures + 1,
      firstFailAt: existing.firstFailAt,
      lockedUntil: existing.lockedUntil,
    };
  }

  if (rec.failures >= BRUTE_FORCE_LIMIT) {
    rec.lockedUntil = now + BRUTE_FORCE_COOLDOWN_MS;
  }

  bruteForceMap.set(ip, rec);
  return rec;
}

/**
 * Reset the `ip`'s failure history. Called after a successful login so
 * the user gets a fresh budget.
 */
export function clearBruteForce(ip: string): void {
  bruteForceMap.delete(ip);
}

/** Snapshot of the current record — for tests + log enrichment. */
export function getBruteForceRecord(ip: string): BruteForceRecord | undefined {
  const rec = bruteForceMap.get(ip);
  return rec ? { ...rec } : undefined;
}

/**
 * Test-only: wipe the process-local brute-force state. Kept out of
 * the default surface so it doesn't pollute public typings — tests
 * reach for it explicitly.
 */
export function resetBruteForceStateForTests(): void {
  bruteForceMap.clear();
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Cookie HMAC                                                               */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * HMAC-SHA-256 hex digest of `timestamp` keyed by `secret`. Pure, no I/O,
 * no time access. Exposed for testing — the rest of the codebase should
 * use `buildCookieValue` / `verifyCookieValue`.
 */
export function signTimestamp(timestamp: number, secret: string): string {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(String(timestamp));
  return hmac.digest('hex');
}

/**
 * Constant-time signature comparison. Returns false on length mismatch
 * rather than throwing — both inputs arrive as opaque hex strings.
 */
export function verifySignature(
  timestamp: number,
  signature: string,
  secret: string,
): boolean {
  const expected = signTimestamp(timestamp, secret);
  if (expected.length !== signature.length) return false;
  // `Buffer.from` with the same encoding yields Buffers of equal length
  // when both hex strings have the same char count; the length guard
  // above guarantees that.
  return crypto.timingSafeEqual(
    Buffer.from(expected, 'hex'),
    Buffer.from(signature, 'hex'),
  );
}

/**
 * Pack a cookie value as `<unix-ms>.<hex-signature>`. The payload is
 * the issuance timestamp; the only stateful secret is the HMAC key.
 */
export function buildCookieValue(timestamp: number, secret: string): string {
  return `${timestamp}.${signTimestamp(timestamp, secret)}`;
}

/**
 * End-to-end cookie check: structurally valid + signature matches +
 * within the 24h max-age window. Pure function (only reads `Date.now()`).
 */
export function verifyCookieValue(
  value: string | undefined | null,
  secret: string,
  nowMs: number = Date.now(),
): boolean {
  const parsed = parseCookieValue(value);
  if (!parsed) return false;
  if (nowMs - parsed.ts > COOKIE_MAX_AGE_MS) return false;
  if (nowMs < parsed.ts) return false; // future-issued → reject
  return verifySignature(parsed.ts, parsed.sig, secret);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Token comparison                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Look up the configured admin token from `process.env`. Returns
 * `null` for missing / empty values — callers should treat that as
 * "admin disabled" rather than matching against an empty string.
 */
export function getAdminToken(): string | null {
  const t = process.env[ADMIN_TOKEN_ENV];
  if (typeof t !== 'string') return null;
  const trimmed = t.trim();
  if (trimmed.length === 0) return null;
  return trimmed;
}

/**
 * Constant-time equality check for two strings. Used to compare a
 * user-supplied token against `getAdminToken()`. Length is NOT
 * considered a secret (the token is presented on every attempt), so
 * a length mismatch short-circuits to false without an extra branch.
 */
export function tokensMatch(expected: string, presented: string): boolean {
  if (expected.length !== presented.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(expected, 'utf8'),
    Buffer.from(presented, 'utf8'),
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Client IP extraction                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Pull the originating IP out of a `Headers` bag. Order of preference:
 *
 *   1. `x-forwarded-for` — first comma-separated token (the leftmost
 *      is the original client when the chain is well-formed).
 *   2. `x-real-ip`        — set by some reverse proxies (nginx +
 *      Cloudflare).
 *   3. The literal string `'unknown'` — bucket key when neither is
 *      set (e.g. local dev / tests passing a stub).
 *
 * Both headers are attacker-controlled in principle; for M13-T2
 * (single-user dev app) this is acceptable. A hostile network layer
 * that can spoof `x-forwarded-for` can also drop the response at will,
 * so we'd be relying on the deployment proxy to set them honestly.
 */
export function getIpFromHeaders(headers: Headers): string {
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return 'unknown';
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Admin decision (test-time helper)                                        */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Node-side port of the admin-route auth decision. Mirrors the
 * decision table implemented in `middleware.ts`, but written as a
 * pure function so the middleware (`./middleware.ts`) and the unit
 * suite (`lib/__tests__/middleware.test.ts`) can both consume it
 * without an Edge→Node toolchain split.
 *
 * Decision matrix:
 *
 *   | path prefix                | cookie      | result                                 |
 *   |----------------------------|-------------|----------------------------------------|
 *   | not admin                  | *           | `allow`                                |
 *   | `/admin/login`             | *           | `allow` (login must always load)       |
 *   | `/api/admin/login`         | *           | `allow`                                |
 *   | `/api/admin/logout`        | *           | `allow` (clear a stale cookie)         |
 *   | `/admin/*` (gated)         | missing     | `redirect /admin/login`, no clear      |
 *   | `/admin/*` (gated)         | invalid/old | `redirect /admin/login`, CLEAR cookie  |
 *   | `/admin/*` (gated)         | valid       | `allow`                                |
 *
 * Calling this from `middleware.ts` was the original plan, but
 * middleware transitively pulls in `node:crypto` through this module
 * — which fails the Edge build. The middleware has its own
 * (equivalent) inline copy in `middleware.ts` that uses the Edge
 * twin; this function is the unit-test surface.
 */
export function decideAdminAuth(input: {
  pathname: string;
  cookieValue?: string | null;
  secret?: string | null;
  nowMs?: number;
}): AdminDecision {
  const { pathname } = input;
  const secret = input.secret ?? getAdminToken();

  // Pass-through: anything outside `/admin` + `/api/admin` is untouched.
  if (!isAdminPath(pathname)) {
    return { action: 'allow' };
  }

  // Login page: always public (route handler enforces rate-limiting).
  if (pathname === '/admin/login' || pathname === '/api/admin/login') {
    return { action: 'allow' };
  }

  // Logout endpoint: always reachable (lets the user drop a stale cookie).
  if (pathname === '/api/admin/logout') {
    return { action: 'allow' };
  }

  // Admin is disabled (no token configured) → bounce to login form;
  // the form then renders the "no token configured" banner.
  if (!secret) {
    return { action: 'redirect', to: '/admin/login', clearCookie: false };
  }

  const cookie = input.cookieValue ?? null;
  if (!cookie) {
    return { action: 'redirect', to: '/admin/login', clearCookie: false };
  }

  const ok = verifyCookieValue(cookie, secret, input.nowMs ?? Date.now());
  if (!ok) {
    // Stale or forged cookie — clear it so the login page starts from
    // a known-good state.
    return { action: 'redirect', to: '/admin/login', clearCookie: true };
  }

  return { action: 'allow' };
}
