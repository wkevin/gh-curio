import Link from 'next/link';
import {
  ArrowLeft,
  Bookmark,
  LayoutDashboard,
  Trash2,
  Shield,
  Activity,
} from 'lucide-react';
import { LlmStatsPanel } from '@/components/llm-stats-panel';
import { TagFavoritesSettings } from '@/components/tag-favorites-settings';
import { currentMonth, getMonthlySummary, getRecentMonthlySummaries } from '@/lib/llm-stats';
import { evaluateBudget } from '@/lib/llm-cost';
import { listTrashedRepos } from '@/lib/repo-store';
import { loadTagFavorites } from '@/lib/tag-favorites-store';
import { isAdminRequest, getUiVisibility } from '@/lib/ui-visibility';

/**
 * Dashboard (formerly labelled "设置" in nav — renamed because the page is
 * a usage / quick-access hub, not a settings form). Two quick-link cards
 * sit above the LLM usage panel:
 *
 *   1. 回收站 — `canViewTrash` controls visibility (admins always see it).
 *       Shows the current trashed-repo count so users know whether there's
 *       anything to restore.
 *   2. 管理 — admins jump straight to /admin; everyone else sees a hint
 *       that admin features are gated by a CURIO_ADMIN_TOKEN.
 *   3. LLM 用量 — monthly token usage + cache hit rate (existing panel).
 *
 * Data flow: the page reads all data on the server and renders synchronously.
 * Refreshes happen when the user navigates back (router.refresh() from any
 * write action reaches here via the SSE → refresh wiring).
 */

type SearchParams = Promise<{ month?: string }>;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const month = sp.month && MONTH_RE.test(sp.month) ? sp.month : currentMonth();

  // Pull LLM usage + trash count + uiVisibility + admin status in
  // parallel. `isAdminRequest` is also captured so we can show the
  // right admin card.
  const [current, previous, recent, trashed, ui, admin, tagFavorites] = await Promise.all([
    getMonthlySummary(month),
    getMonthlySummary(shiftMonth(month, -1)),
    getRecentMonthlySummaries(3),
    listTrashedRepos().catch(() => []),
    getUiVisibility(),
    isAdminRequest(),
    loadTagFavorites(),
  ]);

  const trashCount = trashed.length;

  return (
    <div className="mx-auto max-w-screen-lg px-6 py-10">
      <Link
        href="/"
        className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <ArrowLeft className="h-4 w-4" />
        返回仓库列表
      </Link>

      <header className="mt-4 flex items-center gap-3">
        <LayoutDashboard className="h-6 w-6 text-muted-foreground" />
        <div>
          <h1 className="text-2xl font-bold">看板</h1>
          <p className="text-sm text-muted-foreground">
            用量统计、回收站和管理入口。
          </p>
        </div>
      </header>

      {/* Quick-link cards row. Each card is a self-contained link with
          icon + title + description + (optional) count badge. */}
      <section className="mt-8 grid gap-4 md:grid-cols-2">
        {ui.canViewTrash && (
          <Link
            href="/trash"
            className="group block rounded-xl border bg-card p-5 transition-colors hover:border-foreground/30 focus:outline-none"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="h-5 w-5 text-muted-foreground" />
                <h2 className="font-semibold">回收站</h2>
              </div>
              <span
                className={
                  trashCount > 0
                    ? 'rounded-full bg-foreground/10 px-2 py-0.5 text-xs font-medium tabular-nums'
                    : 'rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums'
                }
              >
                {trashCount}
              </span>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              软删除的 repo 可在 30 天内恢复 / 永久删除。
            </p>
          </Link>
        )}

        <Link
          href={admin ? '/admin' : '/admin/login'}
          className="group block rounded-xl border bg-card p-5 transition-colors hover:border-foreground/30 focus:outline-none"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-muted-foreground" />
              <h2 className="font-semibold">管理</h2>
            </div>
            <span
              className={
                admin
                  ? 'rounded-full bg-foreground/10 px-2 py-0.5 text-xs font-medium'
                  : 'rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground'
              }
            >
              {admin ? '已登录' : '未登录'}
            </span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {admin
              ? '切换 uiVisibility 矩阵 / 管理 token / 暴力破解记录。'
              : '登录后可用所有破坏性操作（删除 / 清空 / admin token）。'}
          </p>
        </Link>
      </section>

      <section className="mt-8">
        <div className="flex items-baseline gap-2">
          <Activity className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            LLM 用量
          </h2>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          计数器在每个 UTC 月初清零。在 Anthropic 上，缓存读取按常规输入费用的 10% 计费，命中率越高成本越低。
        </p>
        <div className="mt-4">
          <LlmStatsPanel
            current={current}
            previous={previous}
            recent={recent}
            budget={evaluateBudget(current)}
            serverTime={new Date().toISOString()}
          />
        </div>
      </section>

      {/* tag收藏 — full management surface. The main page's chip strip
          is the quick-access entry point (save / apply). This page
          hosts the global list, rename / delete, and the
          cross-device export / import. */}
      <section className="mt-8">
        <div className="flex items-baseline gap-2">
          <Bookmark className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            tag收藏
          </h2>
        </div>
        <div className="mt-4">
          <TagFavoritesSettings
            serverFavorites={tagFavorites}
            isAdmin={admin}
          />
        </div>
      </section>
    </div>
  );
}

/** Mirrors the helper in `app/api/llm-stats/route.ts`. Kept inline because
 *  this page is server-only and the API route is a separate execution
 *  context — duplicating 4 lines is cheaper than wiring a shared util. */
function shiftMonth(month: string, deltaMonths: number): string {
  const [y, m] = month.split('-').map((s) => Number(s));
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return currentMonth(d);
}