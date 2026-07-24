/**
 * IF-21-01 / UC-18-01 + UC-16-01 — admin-only button group rendered
 * on `/tags`.
 *
 * The tag-domain admin entry points (e.g. `tag 体检` →
 * `/admin/tags/reconcile`) are admin-only AND only relevant in the
 * tag page's context — they do NOT belong in global nav. This
 * component is the rendering contract for those buttons.
 *
 * Visibility is controlled by `isAdminAuthed`. When false, the
 * component renders `null` (no "disabled" affordance leak — admins
 * and guests see different chrome, the same way global nav does).
 *
 * Server Component — the buttons are plain Links, no client state.
 * The route handler at `/admin/tags/reconcile` enforces auth on
 * the navigation target via `middleware.ts`.
 */
import Link from 'next/link';
import { Inbox } from 'lucide-react';

export interface TagsAdminActionsProps {
  isAdminAuthed: boolean;
}

/**
 * Renders the admin-only action strip on `/tags`. Currently exposes
 * just the reconcile entry point; future tag-domain admin actions
 * (bulk re-suggest, taxonomy export, etc.) join here without
 * expanding the global nav.
 */
export function TagsAdminActions({ isAdminAuthed }: TagsAdminActionsProps) {
  if (!isAdminAuthed) return null;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50/60 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
      <span className="text-xs font-medium uppercase tracking-wide text-amber-900 dark:text-amber-200">
        管理
      </span>
      <Link
        href="/admin/tags/reconcile"
        className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 focus:outline-none transition-colors"
        title="查看因 taxonomy 增删/改名而失效的 repo tag(可批量删除/映射/re-suggest)"
      >
        <Inbox className="h-3.5 w-3.5" />
        tag 体检 / orphan 标签
      </Link>
    </div>
  );
}