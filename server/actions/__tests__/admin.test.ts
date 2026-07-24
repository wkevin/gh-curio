/**
 * UC-18-01 — regression tests for `shieldLogoutAction`.
 *
 * The shield in the global nav is the SINGLE entry / exit point for
 * admin mode. Clicking an authenticated shield posts to this server
 * action, which must:
 *
 *   - Delete the `gh-curio-admin` cookie (so middleware re-classifies
 *     the next request as a guest).
 *   - Redirect to `/` (the repo list) — NOT to `/admin/login`, which
 *     is the legacy `/api/admin/logout` behaviour and would re-route
 *     the user through a screen they just left.
 *
 * We pin both halves here. The cookie-clear is observable through
 * the mocked `cookies().delete()` call; the redirect through
 * `next/navigation`'s `redirect()` (which throws
 * `NEXT_REDIRECT` — the test catches that and inspects `.digest`).
 *
 * Why a regression test rather than an e2e:
 *   - The action is one-shot (cookie delete + redirect) and
 *     trivially mockable. An e2e round-trip adds nothing for a
 *     happy-path coverage, and the failure mode we actually care
 *     about — "did the redirect target regress to /admin/login?" —
 *     is exactly what the mock can assert directly.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { cookiesDelete, cookiesGet, redirectMock } = vi.hoisted(() => ({
  cookiesDelete: vi.fn(),
  cookiesGet: vi.fn(),
  redirectMock: vi.fn(),
}));

vi.mock('next/headers', () => ({
  // Async API (Next 15 cookies() returns a Promise). Return a
  // fixed shape so the action body can read `get` + `delete`.
  cookies: () => ({
    get: cookiesGet,
    delete: cookiesDelete,
  }),
}));

// `redirect()` from next/navigation throws `NEXT_REDIRECT` to bail
// out of the action. Mirror the real behaviour by throwing an
// Error-shaped object whose `.digest` carries the destination, so
// the action body looks the same as it would in a Next runtime.
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    redirectMock(to);
    const err = new Error(`NEXT_REDIRECT:${to}`);
    (err as Error & { digest?: string }).digest = `NEXT_REDIRECT;replace;;${to};307;`;
    throw err;
  },
}));

vi.mock('@/lib/logger', () => ({
  childLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

// The module under test imports `ADMIN_COOKIE_NAME` from
// `lib/admin-token` (re-exported via `lib/admin-shared`). No fs /
// crypto touched; we don't need to mock anything else.

import { shieldLogoutAction } from '../admin';
import { ADMIN_COOKIE_NAME } from '@/lib/admin-token';

describe('shieldLogoutAction (UC-18-01)', () => {
  beforeEach(() => {
    cookiesDelete.mockClear();
    cookiesGet.mockClear();
    redirectMock.mockClear();
  });

  it('deletes the admin cookie', async () => {
    cookiesGet.mockReturnValue({ value: 'cookie-present' });

    await expect(shieldLogoutAction()).rejects.toThrow(/NEXT_REDIRECT/);
    expect(cookiesDelete).toHaveBeenCalledTimes(1);
    expect(cookiesDelete).toHaveBeenCalledWith(ADMIN_COOKIE_NAME);
  });

  it('redirects to the repo list, NOT to /admin/login', async () => {
    cookiesGet.mockReturnValue(undefined);

    await expect(shieldLogoutAction()).rejects.toThrow(/NEXT_REDIRECT/);
    // The redirect target is the contract — pinning it here so a
    // future "let's match the legacy /api/admin/logout behaviour"
    // change gets caught.
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith('/');
    expect(redirectMock).not.toHaveBeenCalledWith('/admin/login');
  });

  it('is a no-op when no cookie was present (still redirects)', async () => {
    // No-cookie click is a degenerate case (shouldn't normally
    // happen because the shield only renders the form-button in
    // authed mode), but we still want the action to be idempotent
    // — `cookies().delete()` on a missing cookie is fine, and the
    // user still lands on `/`.
    cookiesGet.mockReturnValue(undefined);

    await expect(shieldLogoutAction()).rejects.toThrow(/NEXT_REDIRECT/);
    expect(cookiesDelete).toHaveBeenCalledWith(ADMIN_COOKIE_NAME);
    expect(redirectMock).toHaveBeenCalledWith('/');
  });
});