'use client';

/**
 * UC-04-08 优化升级 #1 — admin 列表页「批量回填 4 dim 全空 repo」按钮。
 *
 * Gates the existing IF-17-01 `batchAutoTagAction` server action behind
 * a single-click affordance on the repos list page. The button itself
 * is rendered conditionally by `app/page.tsx` (only when `isAdminRequest()`
 * is true), so non-admin visitors never see it; the server action
 * double-checks `isAdminRequest()` server-side as defence in depth.
 *
 * UX:
 *   - Click → server action runs, button shows spinner + "回填中…"
 *   - Action returns `{ processed, failed, errors[] }` → small inline
 *     summary chip appears next to the button; if any repo was
 *     processed, `router.refresh()` pulls the new tags into the list.
 *   - Hard failure (non-admin / audit error) → friendly Chinese
 *     error rendered as `role="alert"`.
 *
 * LLM failures are non-fatal per IF-17-01 contract — they land in the
 * `errors[]` array, the loop continues, the final returned shape still
 * says "回填了 N 个,失败 M 个" so the admin can see partial progress.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import { batchAutoTagAction } from '@/server/actions/repos';
import { friendlyActionError } from '@/lib/friendly-error';

export function AdminBatchAutoTagButton() {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{
    processed: number;
    failed: number;
    errors: { slug: string; message: string }[];
  } | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const router = useRouter();

  function onClick() {
    if (pending) return;
    setResult(null);
    setFatal(null);
    startTransition(async () => {
      try {
        const r = await batchAutoTagAction();
        setResult(r);
        if (r.processed > 0 || r.failed > 0) {
          // Pull fresh tags into the list. The server action already
          // calls `revalidatePath('/')`, but `router.refresh()` on the
          // client guarantees the in-tab tag chips re-render too.
          router.refresh();
        }
      } catch (e) {
        // Non-admin attempting this from a stale UI, audit-log write
        // failure, or unexpected server error. Translate to Chinese.
        setFatal(friendlyActionError(e));
      }
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent focus:outline-none disabled:opacity-50"
        title="扫描所有 4 个 tag 维度全空的 repo,逐个跑 re-suggest LLM 写入 top-1 tag。仅管理员可见。"
      >
        {pending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {pending ? '回填中…' : '批量回填(空 tag repo)'}
      </button>
      {result && (
        <span
          className="inline-flex items-center gap-2 rounded-md border bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          完成 {result.processed} / 失败 {result.failed}
          {result.errors.length > 0 && (
            <span title={result.errors.map((e) => `${e.slug}: ${e.message}`).join('\n')}>
              (失败明细 hover)
            </span>
          )}
        </span>
      )}
      {fatal && (
        <span
          className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-red-50 px-2 py-0.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
          role="alert"
        >
          <AlertTriangle className="h-3 w-3" />
          {fatal}
        </span>
      )}
    </span>
  );
}
