/**
 * IF-21-01 / UC-18-01 — admin-only top-level nav tabs.
 *
 * Renders two Link tabs (审计日志 / Settings) at the same chrome
 * level as the regular 仓库 / 标签 / 看板 nav. Visible ONLY when
 * `isAdminAuthed` is true. Server Component — no client state.
 *
 * Why not put these inside the existing `<nav>` block in
 * `app/layout.tsx`? Two reasons:
 *
 *   1. **Conditional visibility.** When the cookie is missing, the
 *      tabs simply don't render — not "rendered as disabled", which
 *      would still leak their existence to the user. The whole
 *      branch is hidden.
 *
 *   2. **One place to change.** If a future admin tab joins (e.g.
 *      "/admin/tokens"), the layout edit stays narrow — only the
 *      ShieldButton + AdminNavTabs swap. The base chrome is
 *      unaffected.
 *
 * The tab list is intentionally hard-coded. Adding /admin/tags/reconcile
 * to global nav would violate the IF-21-01 contract (tag 体检 is a
 * tag-domain action, lives at /tags as admin-only buttons, NOT in
 * global chrome). See `components/tags-admin-actions.tsx` for the
 * tag-domain entry point.
 */
import Link from 'next/link';
import { ScrollText, Settings as SettingsIcon } from 'lucide-react';

export interface AdminNavTabsProps {
  isAdminAuthed: boolean;
}

export function AdminNavTabs({ isAdminAuthed }: AdminNavTabsProps) {
  if (!isAdminAuthed) return null;
  return (
    <>
      <Link
        href="/admin/audit"
        className="flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
      >
        <ScrollText className="h-3.5 w-3.5" />
        审计日志
      </Link>
      <Link
        href="/admin/settings"
        className="flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
      >
        <SettingsIcon className="h-3.5 w-3.5" />
        Settings
      </Link>
    </>
  );
}