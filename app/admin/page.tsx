/**
 * IF-21-01 / UC-18-01 — `/admin` is now a compat entry that
 * redirects to `/admin/settings`. The legacy admin home (UI
 * visibility matrix + SmartTag controls) lives at
 * `app/admin/settings/page.tsx`; deep links + bookmarks pointing
 * at `/admin` continue to work via this redirect.
 *
 * Why a server redirect rather than a Next `redirect()` inside a
 * page render?
 *   - Cleaner URL contract: a 307 keeps the method + body intact
 *     for any non-GET caller (no client code path actually does
 *     this today, but the wire shape stays unambiguous).
 *   - No content rendered before the redirect — there is literally
 *     nothing to look at on `/admin` anymore, so we skip the
 *     middleware-protected render step and let the browser handle
 *     the hop.
 *
 * The middleware (`middleware.ts`) still re-verifies the admin
 * cookie on the redirect target — an expired cookie lands on
 * `/admin/login` instead of `/admin/settings`, which is the same
 * behavior as navigating directly to `/admin/settings` with a
 * stale cookie.
 */
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function AdminCompatEntry(): never {
  redirect('/admin/settings');
}