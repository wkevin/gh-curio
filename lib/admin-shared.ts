/**
 * M13-T2 — runtime-agnostic admin-token primitives.
 *
 * The cookie format, the canonical cookie name, and the maximum age
 * are shared between two runtimes:
 *
 *   - **Edge** (`middleware.ts`, `lib/admin-token-edge.ts`) — runs
 *     under Next.js's Edge runtime, which forbids `node:crypto`.
 *   - **Node** (route handlers, server actions, `lib/admin-token.ts`)
 *     — runs server-side under Node, has full `crypto.createHmac`.
 *
 * If the constants lived in either module's body the other runtime
 * would transitively pull in incompatible code (Webpack's "Unhandled
 * scheme" failure we hit on first build). Keeping them here means a
 * module that imports just `admin-shared` is bundleable into both
 * runtimes without extra plumbing.
 *
 * Things that live here on purpose:
 *   - `ADMIN_COOKIE_NAME`            — fixed string.
 *   - `COOKIE_MAX_AGE_MS`            — fixed number.
 *   - `parseCookieValue`              — pure string operations, no
 *                                       crypto. Used by both modules.
 *   - `isAdminPath` / `AdminDecision` — the path classifier + decision
 *                                       types. The Edge middleware
 *                                       needs them too.
 *   - `AdminCooldownError`           — pure data class, no Node APIs.
 *
 * Things that DELIBERATELY do not live here:
 *   - HMAC sign / verify (uses `node:crypto` in Node, `crypto.subtle`
 *     in Edge — too runtime-specific to share).
 *   - Brute-force state (process-local Map — fine in both runtimes,
 *     but only the Node side consults it; the Edge middleware is
 *     stateless beyond cookie verification).
 */

/** Cookie name written by `/api/admin/login` and read by middleware. */
export const ADMIN_COOKIE_NAME = 'gh-curio-admin';

/** Env var holding the admin token. Compared server-side only. */
export const ADMIN_TOKEN_ENV = 'CURIO_ADMIN_TOKEN';

/** 24h, matching the task spec. */
export const COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Thrown when a request is currently in cool-down. Lives here (rather
 * than next to the brute-force Map) so the Edge tier can throw it
 * too if we ever decide to gate, say, a `GET /api/admin/foo` from
 * middleware too.
 */
export class AdminCooldownError extends Error {
  readonly code = 'ADMIN_COOLDOWN' as const;
  readonly remainingMs: number;
  constructor(remainingMs: number) {
    super(
      `Too many failed attempts. Try again in ${Math.ceil(remainingMs / 60_000)} minutes.`,
    );
    this.name = 'AdminCooldownError';
    this.remainingMs = remainingMs;
  }
}

/**
 * Parse a cookie value back into `{ts, sig}`. Returns `null` for
 * anything that doesn't look like `<int>.<hex>` — both runtime
 * checkers (Edge middleware + Node route handlers) reject the cookie
 * the same way.
 */
export function parseCookieValue(value: string | undefined | null): {
  ts: number;
  sig: string;
} | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const dot = value.lastIndexOf('.');
  if (dot <= 0 || dot === value.length - 1) return null;
  const tsStr = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || ts <= 0 || !Number.isInteger(ts)) return null;
  if (!/^[0-9a-f]+$/i.test(sig)) return null;
  return { ts, sig };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Path classification                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Path classifier: anything under `/admin/*` or `/api/admin/*` is
 * admin-gated. The two roots are matched separately because login +
 * logout need their own bypasses handled in the caller.
 */
export function isAdminPath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/api/admin' ||
    pathname.startsWith('/api/admin/')
  );
}

export interface AllowAdmin {
  action: 'allow';
}
export interface RedirectAdmin {
  action: 'redirect';
  to: string;
  clearCookie: boolean;
}
export type AdminDecision = AllowAdmin | RedirectAdmin;
