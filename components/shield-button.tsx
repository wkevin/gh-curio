/**
 * IF-21-01 / UC-18-01 + UC-09-01 优化升级 — the global nav's shield
 * button.
 *
 * Two render modes:
 *
 *   - **Logged out** (default) → plain `<Link href="/admin/login">`.
 *     Renders as a muted-foreground shield icon. Click → login page.
 *
 *   - **Logged in** (`isAdminAuthed`) → `<form action={shieldLogoutAction}>`.
 *     Renders as a SOLID-filled shield with strong contrast (the
 *     UC-09-01 优化升级 rework — the previous subtle `bg-primary/10`
 *     was too easy to miss, users reported "logged in but shield
 *     looks the same"). Click → server action clears the cookie
 *     + redirects to `/`.
 *
 * The component is a Server Component — no client JS needed. Both
 * the link and the form work without hydration, so the first paint
 * already shows the right affordance.
 *
 * Why a `<form action={serverAction}>` rather than a plain POST
 * to `/api/admin/logout`?
 *   - Server Actions integrate with `redirect()` natively (no
 *     client-side router.push hop).
 *   - The `/api/admin/logout` route redirects to `/admin/login`,
 *     which is the wrong target for "leave admin mode" (we want `/`).
 *   - See `server/actions/admin.ts:shieldLogoutAction` for the
 *     matching endpoint.
 */
import Link from 'next/link';
import { Shield } from 'lucide-react';
import { shieldLogoutAction } from '@/server/actions/admin';

export interface ShieldButtonProps {
  isAdminAuthed: boolean;
}

/**
 * The shield is rendered as a `<form>` with a hidden submit button
 * styled as the icon button when logged in. The form `action` is
 * the Server Action reference — Next.js wires this to a fetch POST
 * with the action's encoded payload.
 *
 * Accessibility: the icon-only button needs `aria-label` (it's the
 *   only signal of "this is the admin toggle"). The title attribute
 *   duplicates the label for sighted-mouse tooltip.
 */
export function ShieldButton({ isAdminAuthed }: ShieldButtonProps) {
  if (!isAdminAuthed) {
    return (
      <Link
        href="/admin/login"
        className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
        aria-label="管理（登录）"
        title="管理"
      >
        <Shield className="h-4 w-4" />
      </Link>
    );
  }
  return (
    <form action={shieldLogoutAction}>
      <button
        type="submit"
        // UC-09-01 优化升级 — when logged in, the shield ICON itself
        // turns emerald-600 ("系统认出了你" / pass 语义绿) by relying
        // on `<Shield fill-current />` so the icon inherits the
        // parent's text color. No green background box; the surrounding
        // chrome stays the same (hover/focus use a subtle emerald ring
        // + a tinted hover background so the click target is still
        // distinguishable without flattening the nav bar).
        className="rounded-md p-2 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:ring-offset-1 dark:hover:bg-emerald-950/30 transition-colors"
        aria-label="管理（已登录，点击登出）"
        title="管理（已登录 · 点击登出）"
      >
        <Shield className="h-4 w-4 fill-current" />
      </button>
    </form>
  );
}