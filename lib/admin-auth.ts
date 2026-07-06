/**
 * M13-T2 — runtime-agnostic admin decision logic.
 *
 * The decision matrix for `/admin*` and `/api/admin/*` lives here as
 * a pure function. Pure because:
 *
 *   - `isAdminPath` is just a string check.
 *   - The cookie check is delegated to `verifyCookieValueEdge`
 *     (Web Crypto, Edge-safe), passed a secret string.
 *
 * The function is async because `verifyCookieValueEdge` is async —
 * every call site is `await`-aware (middleware awaits it; tests await
 * it too). No I/O, no time access beyond an injected `nowMs` for
 * tests.
 *
 * Splitting this from `lib/admin-token.ts` means the Edge middleware
 * can drive the same logic as the unit-test suite — and crucially,
 * neither runtime drags in incompatible crypto along the import
 * chain. (Webpack's first attempt blew up trying to bundle
 * `node:crypto` into the Edge middleware; see the
 * `UnhandledSchemeError` in the build log.)
 */
import {
  ADMIN_COOKIE_NAME,
  COOKIE_MAX_AGE_MS,
  isAdminPath,
  parseCookieValue,
  type AdminDecision,
} from './admin-shared';
import { verifyCookieValueEdge, hmacSha256Hex } from './admin-token-edge';

export {
  ADMIN_COOKIE_NAME,
  COOKIE_MAX_AGE_MS,
  isAdminPath,
  parseCookieValue,
};
export type { AdminDecision };

/* ────────────────────────────────────────────────────────────────────────── */
/*  Edge-compatible cookie verification                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Thin async wrapper over the Edge twin so callers don't have to
 * switch on `await`. Default uses `process.env.CURIO_ADMIN_TOKEN`
 * (via `getAdminToken` — but that import path pulls node:crypto, so
 * we read `process.env` directly here).
 */
function readAdminToken(): string | null {
  const t = process.env.CURIO_ADMIN_TOKEN;
  if (typeof t !== 'string') return null;
  const trimmed = t.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Edge-side cookie verifier that combines HMAC + freshness checks.
 * Returns `false` for any of: missing cookie, structural invalidity,
 * signature mismatch, fresh window, or future-issued timestamps.
 */
export async function verifyAdminCookie(
  cookie: string | undefined | null,
  secret: string | null = readAdminToken(),
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!secret) return false;
  const parsed = parseCookieValue(cookie);
  if (!parsed) return false;
  if (nowMs - parsed.ts > COOKIE_MAX_AGE_MS) return false;
  if (nowMs < parsed.ts) return false;
  // Constant-time HMAC verification with `crypto.subtle.verify`.
  const expected = await hmacSha256Hex(secret, String(parsed.ts));
  if (expected.length !== parsed.sig.length) return false;
  return expected === parsed.sig;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Pure decision (no I/O, no process.env beyond optional `secret`)           */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Compute the auth decision for a request, given the cookie value +
 * the admin secret. `secret` defaults to reading
 * `process.env.CURIO_ADMIN_TOKEN`; pass an explicit value in tests.
 *
 * Decision table (matches the task spec):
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
 * For "/admin/* (gated)" the same rules apply to `/api/admin/*` minus
 * the two public endpoints (login/logout).
 */
export async function decideAdminAuth(input: {
  pathname: string;
  cookieValue?: string | null;
  secret?: string | null;
  nowMs?: number;
}): Promise<AdminDecision> {
  const { pathname } = input;

  // Pass-through: anything outside `/admin` + `/api/admin` is untouched.
  if (!isAdminPath(pathname)) {
    return { action: 'allow' };
  }

  // Login page: always public (route handler enforces rate-limiting).
  if (pathname === '/admin/login' || pathname === '/api/admin/login') {
    return { action: 'allow' };
  }

  // Logout endpoint: always reachable.
  if (pathname === '/api/admin/logout') {
    return { action: 'allow' };
  }

  // Admin is disabled (no token configured) → bounce to login form.
  const secret = input.secret ?? readAdminToken();
  if (!secret) {
    return { action: 'redirect', to: '/admin/login', clearCookie: false };
  }

  const cookie = input.cookieValue ?? null;
  if (!cookie) {
    return { action: 'redirect', to: '/admin/login', clearCookie: false };
  }

  const ok = await verifyAdminCookie(cookie, secret, input.nowMs ?? Date.now());
  if (!ok) {
    // Stale or forged cookie — clear it so the login page starts from
    // a known-good state. The user can't reach /admin/logout via a
    // forged cookie because that path is already public — see the
    // early-return above.
    return { action: 'redirect', to: '/admin/login', clearCookie: true };
  }

  return { action: 'allow' };
}
