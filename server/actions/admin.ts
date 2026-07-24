'use server';

/**
 * IF-21-01 / UC-18-01 — server actions backing the global nav admin
 * state machine.
 *
 * The global nav's shield button is the single source of truth for
 * "am I in admin mode" + the single click target for entering or
 * leaving it. Two flows:
 *
 *   - Not authenticated → shield links to `/admin/login`.
 *   - Authenticated     → shield is a `<form action={shieldLogoutAction}>`
 *                          that clears the cookie and redirects to `/`.
 *
 * Why a Server Action instead of POSTing to `/api/admin/logout`?
 *   - The existing route handler there redirects to `/admin/login`
 *     (so a stale-cookie-clearing GET still ends up somewhere useful),
 *     but the spec for the shield is "clear cookie + back to /"
 *     (仓库页 / 见 add.md §6.4 管理工作区导航).
 *   - A Server Action gives us `redirect('/')` from the action body
 *     directly + `cookies().delete()` in one call, no client-side
 *     hop. Same cookie-clear semantics; cleaner redirect target.
 *
 * The action is intentionally minimal — no rate limiting, no audit
 * log. Logout is a UX action, not a security boundary; the cookie
 * is in the user's own browser.
 */
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ADMIN_COOKIE_NAME } from '@/lib/admin-token';
import { childLogger } from '@/lib/logger';

const actionLog = childLogger('admin.shield');

/**
 * Clear the admin cookie and bounce back to the repo list.
 *
 * The action is wired to a plain `<form>` button in
 * `components/shield-button.tsx`. The redirect uses Next's
 * `redirect()` (which throws a `NEXT_REDIRECT` signal) — never
 * returns control to the client.
 *
 * Failures (no cookie present, malformed cookie) are not errors —
 * `cookies().delete()` is a no-op when the cookie is missing, and
 * `redirect()` always succeeds. Logging the rare case where the
 * cookie was *already* gone helps catch stale-tab weirdness but is
 * not surfaced to the user.
 */
export async function shieldLogoutAction(): Promise<void> {
  const store = await cookies();
  const hadCookie = store.get(ADMIN_COOKIE_NAME) !== undefined;
  store.delete(ADMIN_COOKIE_NAME);
  actionLog.info({ hadCookie }, 'shield logout: cookie cleared');
  redirect('/');
}