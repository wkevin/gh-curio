/**
 * IF-21-01 / UC-18-01 — `/admin/settings` (formerly `/admin`).
 *
 * The settings page is the admin's home — UI visibility matrix +
 * SmartTag controls. The legacy `/admin` route is now a 307 redirect
 * here (see `app/admin/page.tsx`); direct entry to this URL is the
 * preferred path.
 *
 * The standalone logout button that lived on the legacy `/admin`
 * page is GONE. Per add.md §6.4 + UC-18-01 DOD #5, the shield in the
 * global nav is the single login / logout entry point. Keeping a
 * second "logout" button here would re-introduce the parallel
 * state-tracking that the redesign was meant to eliminate.
 *
 * The page header explains the security model — admin override
 * ignores `uiVisibility` (so a self-locked-out operator can flip
 * switches back on without losing access). This is the same banner
 * the legacy page had; we just dropped the logout button.
 */
import { Shield } from 'lucide-react';
import { getUiVisibility, DEFAULT_UI_VISIBILITY } from '@/lib/ui-visibility';
import { loadUserConfig } from '@/lib/user-config';
import { AdminControls } from '../admin-controls';
import { SmartTagControls } from '../smarttag-controls';

export const dynamic = 'force-dynamic';
// Server component — no need for explicit `runtime` since this file
// has no 'use client' directive and the default is Node.

export default async function AdminSettingsPage() {
  const [ui, userCfg] = await Promise.all([
    getUiVisibility(),
    loadUserConfig(),
  ]);

  return (
    <div className="mx-auto max-w-screen-lg px-6 py-10">
      <header className="flex items-center gap-3">
        <Shield className="h-6 w-6 text-muted-foreground" />
        <div className="flex-1">
          <h1 className="text-2xl font-bold">管理 · Settings</h1>
          <p className="text-sm text-muted-foreground">
            调整 UI 可见性矩阵与未来扩展（token rotate / session 列表 / audit log）。
          </p>
        </div>
        {/*
          IF-21-01 / UC-18-01: the standalone logout button is gone.
          The shield in the global nav is the single entry / exit point
          for admin mode (see add.md §6.4). A second logout button
          here would re-introduce the parallel state tracking the
          redesign was meant to eliminate.
        */}
      </header>

      <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        管理页面始终可用所有操作，与 <code>uiVisibility</code> 矩阵无关。
        本页面只能通过 <code>CURIO_ADMIN_TOKEN</code> 鉴权访问。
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