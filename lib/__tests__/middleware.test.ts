/**
 * M13-T2 — middleware path-routing tests.
 *
 * The middleware's behaviour is encoded entirely in
 * `decideAdminAuth`, so this test suite exercises that pure
 * function via a small `Request` construction. We do NOT construct a
 * real `NextRequest` because that pulls next/server into the test
 * bundle; `decideAdminAuth` takes a `pathname` string + cookie value
 * (both plaintext) which covers every call site inside
 * `middleware.ts`.
 *
 * Coverage:
 *   - Non-admin paths are always passed through.
 *   - `/admin/login` is public (no cookie needed).
 *   - `/api/admin/login` and `/api/admin/logout` are public.
 *   - Missing cookie → redirect, no clear.
 *   - Stale cookie (older than 24h) → redirect + CLEAR.
 *   - Tampered cookie (signature mismatch) → redirect + CLEAR.
 *   - Future-issued cookie → redirect + CLEAR.
 *   - Valid cookie → allow.
 *   - Disabled admin (no CURIO_ADMIN_TOKEN) → redirect, no clear.
 *   - Per-path: `/admin`, `/admin/foo`, `/api/admin/anything`,
 *     `/api/admin/login`, `/api/admin/logout`.
 */
import { describe, it, expect } from 'vitest';
import {
  ADMIN_COOKIE_NAME,
  buildCookieValue,
} from '../admin-token';
import { decideAdminAuth } from '../admin-auth';

const SECRET = 'unit-test-secret';

function cookieFor(ts: number, secret: string = SECRET): string {
  return buildCookieValue(ts, secret);
}

describe('decideAdminAuth — pass-through (non-admin paths)', () => {
  it.each([
    '/',
    '/repos',
    '/repos/facebook/react',
    '/tags',
    '/settings',
    '/api/events',
    '/api/repos',
    '/api/llm-stats',
  ])('passes through %s untouched', async (pathname) => {
    expect(await decideAdminAuth({ pathname, secret: SECRET })).toEqual({
      action: 'allow',
    });
  });
});

describe('decideAdminAuth — public admin endpoints', () => {
  it('allows /admin/login with no cookie', async () => {
    expect(
      await decideAdminAuth({ pathname: '/admin/login', secret: SECRET }),
    ).toEqual({ action: 'allow' });
  });

  it('allows /admin/login even when a (stale) cookie is present', async () => {
    // Login page should never bounce — a stale cookie should be
    // overwritten by a successful submission, not used as a reason
    // to block the page.
    const stale = cookieFor(Date.now() - 25 * 60 * 60 * 1000);
    expect(
      await decideAdminAuth({
        pathname: '/admin/login',
        cookieValue: stale,
        secret: SECRET,
      }),
    ).toEqual({ action: 'allow' });
  });

  it('allows /api/admin/login even with no cookie', async () => {
    expect(
      await decideAdminAuth({ pathname: '/api/admin/login', secret: SECRET }),
    ).toEqual({ action: 'allow' });
  });

  it('allows /api/admin/logout even with no cookie', async () => {
    // The user might be trying to drop a stale cookie from a previous
    // session — the logout endpoint must always be reachable.
    expect(
      await decideAdminAuth({ pathname: '/api/admin/logout', secret: SECRET }),
    ).toEqual({ action: 'allow' });
  });
});

describe('decideAdminAuth — gated /admin/* and /api/admin/*', () => {
  const now = 1_700_000_000_000;

  it('redirects to /admin/login when the cookie is missing (/admin)', async () => {
    expect(
      await decideAdminAuth({
        pathname: '/admin',
        cookieValue: null,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({
      action: 'redirect',
      to: '/admin/login',
      clearCookie: false,
    });
  });

  it('redirects to /admin/login when the cookie is missing (/admin/<deep>)', async () => {
    expect(
      await decideAdminAuth({
        pathname: '/admin/some/sub',
        cookieValue: null,
        secret: SECRET,
      }),
    ).toEqual({ action: 'redirect', to: '/admin/login', clearCookie: false });
  });

  it('redirects and clears on an invalid signature (/admin)', async () => {
    const bad = buildCookieValue(now - 60_000, 'wrong-secret');
    expect(
      await decideAdminAuth({
        pathname: '/admin',
        cookieValue: bad,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({
      action: 'redirect',
      to: '/admin/login',
      clearCookie: true,
    });
  });

  it('redirects and clears when the cookie is older than 24h', async () => {
    const stale = cookieFor(now - 25 * 60 * 60 * 1000);
    expect(
      await decideAdminAuth({
        pathname: '/admin',
        cookieValue: stale,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({
      action: 'redirect',
      to: '/admin/login',
      clearCookie: true,
    });
  });

  it('redirects and clears on future-issued cookie', async () => {
    const future = cookieFor(now + 5 * 60_000, SECRET);
    expect(
      await decideAdminAuth({
        pathname: '/admin',
        cookieValue: future,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({
      action: 'redirect',
      to: '/admin/login',
      clearCookie: true,
    });
  });

  it('allows a fresh, correctly-signed cookie', async () => {
    const fresh = cookieFor(now - 60_000, SECRET);
    expect(
      await decideAdminAuth({
        pathname: '/admin',
        cookieValue: fresh,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({ action: 'allow' });
  });

  it('allows a fresh cookie for a nested admin path', async () => {
    const fresh = cookieFor(now - 60_000, SECRET);
    expect(
      await decideAdminAuth({
        pathname: '/admin/users/42/edit',
        cookieValue: fresh,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({ action: 'allow' });
  });

  it('gates /api/admin/* the same way', async () => {
    // Pick a non-login, non-logout admin API path that doesn't exist
    // today — middleware doesn't care, it just enforces auth.
    const good = cookieFor(now - 60_000, SECRET);
    expect(
      await decideAdminAuth({
        pathname: '/api/admin/future-endpoint',
        cookieValue: good,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({ action: 'allow' });

    const bad = cookieFor(now - 60_000, 'wrong-secret');
    expect(
      await decideAdminAuth({
        pathname: '/api/admin/future-endpoint',
        cookieValue: bad,
        secret: SECRET,
        nowMs: now,
      }),
    ).toEqual({
      action: 'redirect',
      to: '/admin/login',
      clearCookie: true,
    });
  });
});

describe('decideAdminAuth — admin disabled (no env token)', () => {
  it('redirects /admin with no cookie', async () => {
    expect(
      await decideAdminAuth({ pathname: '/admin', secret: null }),
    ).toEqual({
      action: 'redirect',
      to: '/admin/login',
      clearCookie: false,
    });
  });

  it('redirects (without clearing) when a stale cookie is presented', async () => {
    // Without a configured token we have no way to verify any
    // signature, so we can't safely `clearCookie` (we'd be trashing
    // a still-unverified user state). Bounce them to /admin/login
    // where the friendly "no token configured" banner explains.
    const stale = cookieFor(Date.now() - 60_000, 'unused');
    expect(
      await decideAdminAuth({
        pathname: '/admin',
        cookieValue: stale,
        secret: null,
      }),
    ).toEqual({
      action: 'redirect',
      to: '/admin/login',
      clearCookie: false,
    });
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Cookie name plumbing                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

describe('ADMIN_COOKIE_NAME constant', () => {
  it('is the only name we expose (sanity)', () => {
    expect(ADMIN_COOKIE_NAME).toBe('gh-curio-admin');
  });
});
