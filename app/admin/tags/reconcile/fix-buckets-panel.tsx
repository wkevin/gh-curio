'use client';

/**
 * UC-16-01 优化升级 — `FixBucketsPanel` (cross-dimension tag-fix integrity).
 *
 * Companion to `ReconcilePanel`: the latter cleans up *orphan slugs* (slugs
 * no longer present in taxonomy); this one cleans up *mis-bucketed slugs*
 * (slugs present in taxonomy, but parked under the wrong dimension bucket
 * — a legacy of a cross-dimension rename where the slug was updated but
 * the bucket key wasn't).
 *
 * Two-step flow (admin-driven):
 *  1. **预览** (preview, dry-run) — calls `fixMisbucketedTagsAction({ apply: false })`
 *     and renders the per-repo move list. Nothing on disk changes.
 *  2. **应用** (apply) — calls the same action with `apply: true`, which
 *     writes each affected repo's `notes.md` via `patchRepo` (atomic +
 *     per-repo file lock). Disabled until a preview shows changes.
 *
 * Body of every `notes.md` is never touched — `patchRepo` reuses the
 * on-disk body verbatim. Orphan tags are preserved in place (their
 * cleanup belongs to `ReconcilePanel` / `reconcileTagsAction`).
 */

import { useState, useTransition } from 'react';
import {
  fixMisbucketedTagsAction,
  type FixMisbucketedResult,
} from '@/server/actions/repos';
import { cn } from '@/lib/utils';

type Mode = 'idle' | 'previewed' | 'applied';

export function FixBucketsPanel() {
  const [result, setResult] = useState<FixMisbucketedResult | null>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(apply: boolean) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await fixMisbucketedTagsAction({ apply });
        setResult(res);
        setMode(apply ? 'applied' : 'previewed');
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  const applyDisabled =
    pending || !result || result.filesAffected === 0 || mode === 'applied';

  return (
    <section
      className="mb-6 rounded-md border border-amber-300 bg-amber-50/50 p-4 dark:border-amber-800 dark:bg-amber-950/20"
      aria-label="跨维度 tag bucket 修复"
    >
      <header className="mb-2">
        <h2 className="text-base font-semibold">跨维度 tag bucket 修复</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          当某个 tag 从一个维度搬到另一个维度(例如
          <code className="mx-1 rounded bg-muted px-1 py-0.5 text-[11px]">
            s-ai/01-agent
          </code>
          → <code className="mx-1 rounded bg-muted px-1 py-0.5 text-[11px]">d-ai/01-agent</code>
          )后,frontmatter 的 <code>tags.*</code> bucket key 可能没跟着更新,
          留下 slug 与 bucket 不一致的脏数据。本工具以当前 taxonomy 为权威,
          把每个 repo 的 tag 搬回它该在的 bucket。slug 本身和正文 body 都不动。
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => run(false)}
          disabled={pending}
          className="rounded-md border bg-background px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
        >
          {pending && mode === 'idle' ? '预览中…' : '预览'}
        </button>
        <button
          type="button"
          onClick={() => run(true)}
          disabled={applyDisabled}
          title={
            mode === 'applied'
              ? '已应用;再次预览可查看最新状态'
              : result?.filesAffected === 0
                ? '当前没有需要搬移的 tag,无需应用'
                : '按当前预览结果把 mis-bucketed tag 搬回正确维度'
          }
          className={cn(
            'rounded-md px-3 py-1.5 text-sm disabled:opacity-50',
            'bg-primary text-primary-foreground hover:bg-primary/90',
          )}
        >
          {pending && mode !== 'idle' ? '应用中…' : '应用'}
        </button>
        {result && (
          <span className="text-xs text-muted-foreground">
            扫描 <strong>{result.scanned}</strong> 个 repo
            {mode === 'applied' ? ' · 已应用' : mode === 'previewed' ? ' · 仅预览' : ''}
          </span>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-2 text-sm text-red-700 dark:text-red-400"
        >
          {error}
        </p>
      )}

      {result && (
        <div className="mt-3 rounded-md border bg-muted/30 p-3 text-xs">
          <p>
            <strong>待改 repo:</strong> {result.filesAffected} ·{' '}
            <strong>搬移:</strong> {result.totalMoves} ·{' '}
            <strong>orphan(保留):</strong> {result.totalOrphans}
          </p>

          {result.filesAffected === 0 ? (
            <p className="mt-2 text-muted-foreground">
              ✅ 所有 tag 都在正确的 bucket 里,无需修复。
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {result.files.slice(0, 20).map((f) => (
                <li key={f.slug} className="font-mono">
                  <div>
                    <span className="font-semibold">{f.slug}</span>
                    <span className="ml-2 text-muted-foreground">
                      {f.moves} 搬移
                      {f.orphans > 0 ? `, ${f.orphans} orphan 保留` : ''}
                    </span>
                  </div>
                  {f.moveDetails.length > 0 && (
                    <ul className="ml-4 mt-1 list-disc space-y-0.5 text-[11px]">
                      {f.moveDetails.map((m) => (
                        <li key={`${m.slug}-${m.fromDim}`}>
                          <code>{m.slug}</code>: {m.fromDim} → {m.toDim}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {result.files.length > 20 && (
                <li className="text-muted-foreground">
                  … 还有 {result.files.length - 20} 个 repo 略(全部已在上方统计中)
                </li>
              )}
            </ul>
          )}

          {mode === 'previewed' && result.filesAffected > 0 && (
            <p className="mt-3 text-amber-800 dark:text-amber-300">
              ⚠ 仅预览,未写盘。点「应用」确认写入。
            </p>
          )}
          {mode === 'applied' && result.filesAffected > 0 && (
            <p className="mt-3 text-green-800 dark:text-green-300">
              ✓ 已写入 {result.filesAffected} 个 repo 的{' '}
              <code>notes.md</code>(仅 <code>tags:</code> 段,body 未变)。
            </p>
          )}
        </div>
      )}
    </section>
  );
}
