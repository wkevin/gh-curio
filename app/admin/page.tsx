/**
 * M13-T2 — `/admin` page (server component, hybrid render).
 *
 * The page reads `uiVisibility` from `data/config.json` on the
 * server, then hands a serialised object to the client-side controls
 * component. The server round-trip is the cheapest way to pin the
 * initial state — the client subsequently mutates via Server Actions.
 *
 * Notice the page header explicitly notes that the admin UI ignores
 * the visibility matrix itself: a user who flipped `canAddRepo=false`
 * can re-enable it from this page without losing access. That's the
 * whole point of separating "user-level UI gating" from
 * "admin-protected".
 */
import { Shield, LogOut, ScrollText, Inbox } from 'lucide-react';
import Link from 'next/link';
import { getUiVisibility, DEFAULT_UI_VISIBILITY } from '@/lib/ui-visibility';
import { loadUserConfig } from '@/lib/user-config';
import { AdminControls } from './admin-controls';
import { SmartTagControls } from './smarttag-controls';

export const dynamic = 'force-dynamic';
// Server component — no need for explicit `runtime` since this file
// has no 'use client' directive and the default is Node.

export default async function AdminPage() {
  const [ui, userCfg] = await Promise.all([
    getUiVisibility(),
    loadUserConfig(),
  ]);

  return (
    <div className="mx-auto max-w-screen-lg px-6 py-10">
      <header className="flex items-center gap-3">
        <Shield className="h-6 w-6 text-muted-foreground" />
        <div className="flex-1">
          <h1 className="text-2xl font-bold">管理</h1>
          <p className="text-sm text-muted-foreground">
            调整 UI 可见性矩阵与未来扩展（token rotate / session 列表 / audit log）。
          </p>
        </div>
        {/* The logout form POSTs to /api/admin/logout and clears the
            cookie. Plain <form action> so it works without JS. */}
        <form action="/api/admin/logout" method="POST">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            登出
          </button>
        </form>
      </header>

      <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        管理页面始终可用所有操作，与 <code>uiVisibility</code> 矩阵无关。
        本页面只能通过 <code>CURIO_ADMIN_TOKEN</code> 鉴权访问。
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Link
          href="/admin/audit"
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none"
        >
          <ScrollText className="h-3.5 w-3.5" />
          查看审计日志
        </Link>
        <Link
          href="/admin/tags/reconcile"
          className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 focus:outline-none"
          title="查看因 taxonomy 增删/改名而失效的 repo tag(可批量删除/映射/re-suggest)"
        >
          <Inbox className="h-3.5 w-3.5" />
          tag 体检 / orphan 标签
        </Link>
      </div>

      <section className="mt-8 space-y-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            UI 可见性矩阵
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            控制哪些操作按钮可见，以及对应的 server action 是否允许写入。
            配置写入 <code>data/config.json</code>。
          </p>
        </div>

        <AdminControls initial={ui} defaults={DEFAULT_UI_VISIBILITY} />

        <div className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
          <p>
            这是 UI 可见性控制 + 单密码鉴权，不是完整认证系统。
            可直接编辑 <code>data/config.json</code> 绕过 UI；泄露{' '}
            <code>CURIO_ADMIN_TOKEN</code> 等于失去 admin 保护。
          </p>
        </div>
      </section>

      <section className="mt-10 space-y-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            SmartTag (Sprint 5)
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            AI 打标增强 + 用户级 taxonomy 覆盖。
            配置写入 <code>$USER_ROOT/config.json</code> 与{' '}
            <code>$USER_ROOT/taxonomy.yml</code>。
          </p>
        </div>
        <SmartTagControls initialAutoApplyTop1={userCfg.isAutoApplyTop1Tags ?? false} />
      </section>
    </div>
  );
}
