'use client';

/**
 * IF-25-03 — interactive bits of `/admin/refresh`.
 *
 * Mirrors the `audit` admin page (no client-router state — plain GET
 * links) so deep links survive reload. Manual trigger is a Server
 * Action button that posts to `refreshStaleReposAction`; the page
 * revalidates on its own so a button click returns to a populated
 * viewer.
 */

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Database, RefreshCw, AlertCircle, History, CheckCircle2, XCircle } from 'lucide-react';
import {
  refreshStaleReposAction,
  toggleAutoRefreshAction,
} from '@/server/actions/refresh-stale-repos';
import type { RefreshSummary } from '@/lib/refresh-log';
import type { SchedulerStatus } from '@/lib/refresh-scheduler';
import { formatLocalTime } from '@/lib/date-format';

type RefreshReasonFilter = 'ok' | 'failed' | undefined;
type TriggerFilter = 'daemon' | 'manual' | 'admin' | undefined;

interface AdminPanelProps {
  status: SchedulerStatus;
  summaries: {
    last7d: RefreshSummary;
    last30d: RefreshSummary;
    last90d: RefreshSummary;
  };
  viewer: {
    entries: import('@/lib/refresh-log').RefreshLogEntry[];
    page: number;
    pages: number;
    total: number;
    size: number;
  };
  filters: {
    slug?: string;
    result?: RefreshReasonFilter;
    trigger?: TriggerFilter;
  };
}

function buildHref(
  base: { slug?: string; result?: RefreshReasonFilter; trigger?: TriggerFilter; page?: number },
  overrides: Partial<AdminPanelProps['filters'] & { page?: number }> = {},
): string {
  const params = new URLSearchParams();
  const slug = overrides.slug !== undefined ? overrides.slug : base.slug;
  const result = overrides.result !== undefined ? overrides.result : base.result;
  const trigger = overrides.trigger !== undefined ? overrides.trigger : base.trigger;
  if (slug) params.set('slug', slug);
  if (result) params.set('result', result);
  if (trigger) params.set('trigger', trigger);
  // Changing filters resets to page 1; explicit page number wins.
  const nextPage =
    overrides.page ??
    (overrides.slug !== undefined ||
    overrides.result !== undefined ||
    overrides.trigger !== undefined
      ? 1
      : base.page);
  if (nextPage && nextPage > 1) params.set('page', String(nextPage));
  const qs = params.toString();
  return qs ? `/admin/refresh?${qs}` : '/admin/refresh';
}

function StatCard({
  title,
  total,
  ok,
  failed,
  icon,
}: {
  title: string;
  total: number;
  ok: number;
  failed: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
        {icon}
      </div>
      <div className="mt-2 flex items-baseline gap-3">
        <span className="text-2xl font-bold tabular-nums">{total}</span>
        <span className="inline-flex items-center gap-1 text-xs text-green-700 dark:text-green-300">
          <CheckCircle2 className="h-3 w-3" />
          {ok}
        </span>
        <span className="inline-flex items-center gap-1 text-xs text-red-700 dark:text-red-300">
          <XCircle className="h-3 w-3" />
          {failed}
        </span>
      </div>
    </div>
  );
}

export function RefreshAdminPanel({
  status,
  summaries,
  viewer,
  filters,
}: AdminPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [batchResult, setBatchResult] = useState<string | null>(null);

  const manualTrigger = () => {
    setBatchResult(null);
    startTransition(async () => {
      const res = await refreshStaleReposAction();
      if (!res.ok) {
        setBatchResult(
          `失败: ${res.errors[0]?.error ?? 'unknown'} (刷新 ${res.refreshed}/${res.attempted})`,
        );
      } else {
        setBatchResult(`已刷新 ${res.refreshed} 条 (阈值 ${res.thresholdDays}d)`);
      }
      router.refresh();
    });
  };

  const toggle = () => {
    startTransition(async () => {
      const fd = new FormData();
      fd.set('enabled', String(!status.enabled));
      await toggleAutoRefreshAction(fd);
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      {/* Status cards (last 7/30/90 days) */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <History className="h-4 w-4" /> 最近刷新统计
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard
            title="近 7 天"
            total={summaries.last7d.total}
            ok={summaries.last7d.ok}
            failed={summaries.last7d.failed}
            icon={<RefreshCw className="h-4 w-4 text-muted-foreground" />}
          />
          <StatCard
            title="近 30 天"
            total={summaries.last30d.total}
            ok={summaries.last30d.ok}
            failed={summaries.last30d.failed}
            icon={<RefreshCw className="h-4 w-4 text-muted-foreground" />}
          />
          <StatCard
            title="近 90 天"
            total={summaries.last90d.total}
            ok={summaries.last90d.ok}
            failed={summaries.last90d.failed}
            icon={<RefreshCw className="h-4 w-4 text-muted-foreground" />}
          />
        </div>
      </section>

      {/* Daemon status + manual toggle */}
      <section className="rounded-lg border bg-card p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Database className="h-4 w-4" /> 调度器状态
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="text-xs text-muted-foreground">是否启用</div>
            <div className="text-base font-medium">{status.enabled ? '启用' : '已关闭'}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">上一次</div>
            <div className="text-base font-medium">
              {status.lastRunAt ? formatLocalTime(status.lastRunAt) : '尚未运行'}
              {status.lastRunResult ? <span className="ml-2 text-xs text-muted-foreground">{status.lastRunResult}</span> : null}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">下一次</div>
            <div className="text-base font-medium">
              {status.enabled && status.nextRunAt ? formatLocalTime(status.nextRunAt) : '未排期'}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">上一次目标</div>
            <div className="text-base font-medium">
              {status.lastRunTargetCount > 0 ? `${status.lastRunTargetCount} 条` : '—'}
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={manualTrigger}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${pending ? 'animate-spin' : ''}`} />
            {pending ? '刷新中…' : 'Refresh All Stale Now'}
          </button>
          <button
            type="button"
            onClick={toggle}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
          >
            {status.enabled ? '停止 daemon' : '启动 daemon'}
          </button>
          {batchResult && (
            <span
              className={
                batchResult.startsWith('失败')
                  ? 'inline-flex items-center gap-1 text-xs text-red-700 dark:text-red-300'
                  : 'inline-flex items-center gap-1 text-xs text-green-700 dark:text-green-300'
              }
            >
              {batchResult.startsWith('失败') ? (
                <AlertCircle className="h-3 w-3" />
              ) : (
                <CheckCircle2 className="h-3 w-3" />
              )}
              {batchResult}
            </span>
          )}
        </div>
      </section>

      {/* Viewer */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <History className="h-4 w-4" /> 历史记录
        </h2>
        <form method="get" className="mb-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            name="slug"
            defaultValue={filters.slug ?? ''}
            placeholder="slug 过滤（owner/name）"
            className="flex-1 min-w-[180px] rounded-md border bg-background px-3 py-1.5 text-sm focus:outline-none"
          />
          <select
            name="result"
            defaultValue={filters.result ?? ''}
            className="rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none"
          >
            <option value="">全部 result</option>
            <option value="ok">ok</option>
            <option value="failed">failed</option>
          </select>
          <select
            name="trigger"
            defaultValue={filters.trigger ?? ''}
            className="rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none"
          >
            <option value="">全部 trigger</option>
            <option value="daemon">daemon</option>
            <option value="manual">manual</option>
            <option value="admin">admin</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-sm hover:bg-accent focus:outline-none"
          >
            过滤
          </button>
        </form>

        {viewer.entries.length === 0 ? (
          <div className="rounded-md border border-dashed bg-muted/30 p-6 text-center text-sm text-muted-foreground">
            {filters.slug || filters.result || filters.trigger
              ? '当前过滤条件下无记录。'
              : '尚无刷新记录——后台 daemon 启动后或点击「Refresh All Stale Now」即可产生。'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">时间</th>
                  <th className="px-3 py-2">trigger</th>
                  <th className="px-3 py-2">slug</th>
                  <th className="px-3 py-2">reason</th>
                  <th className="px-3 py-2">result</th>
                  <th className="px-3 py-2">耗时</th>
                  <th className="px-3 py-2">错误</th>
                </tr>
              </thead>
              <tbody>
                {viewer.entries.map((entry, idx) => (
                  <tr key={`${entry.ts}-${idx}`} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs">
                      {formatLocalTime(entry.ts)}
                    </td>
                    <td className="px-3 py-2 text-xs">{entry.trigger}</td>
                    <td className="px-3 py-2 font-mono text-xs">{entry.slug}</td>
                    <td className="px-3 py-2 text-xs">{entry.reason}</td>
                    <td className="px-3 py-2 text-xs">
                      {entry.result === 'ok' ? (
                        <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-300">
                          <CheckCircle2 className="h-3 w-3" /> ok
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300">
                          <XCircle className="h-3 w-3" /> failed
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs tabular-nums">
                      {entry.durationMs} ms
                    </td>
                    <td className="px-3 py-2 text-xs text-red-700 dark:text-red-300">
                      {entry.error ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {viewer.pages > 1 && (
          <nav className="mt-3 flex items-center justify-center gap-2 text-sm">
            {viewer.page > 1 && (
              <Link
                href={buildHref(filters, { page: viewer.page - 1 })}
                className="rounded-md border px-3 py-1 hover:bg-accent"
              >
                上一页
              </Link>
            )}
            <span className="text-muted-foreground">
              第 {viewer.page} / {viewer.pages} 页(共 {viewer.total} 条)
            </span>
            {viewer.page < viewer.pages && (
              <Link
                href={buildHref(filters, { page: viewer.page + 1 })}
                className="rounded-md border px-3 py-1 hover:bg-accent"
              >
                下一页
              </Link>
            )}
          </nav>
        )}
      </section>

    </div>
  );
}
