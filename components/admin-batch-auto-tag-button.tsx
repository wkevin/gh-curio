'use client';

/**
 * UC-04-08 优化升级 #2 (与 IF-17-01 优化升级 同 1 项) —
 * 「批量回填 4 dim 全空 repo」按钮 + 可关闭 progress overlay。
 *
 * Wraps the existing `batchAutoTagAction` server action with a modal that
 * shows: spinner + indeterminate progress bar + final summary (`processed`
 * / `failed` / per-repo error list) + close button. Server returns the
 * full batch summary in one `await`; per-repo streaming would require a
 * server-side change (rejected for v1), so the live "正在处理 repo X"
 * stage isn't visible in the overlay — only the final state.
 *
 * Admin auth is enforced by middleware (UC-09-01) and re-checked inside
 * the server action (defence in depth); this component doesn't add its
 * own admin gate.
 */
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Sparkles, X } from 'lucide-react';
import { batchAutoTagAction } from '@/server/actions/repos';
import { friendlyActionError } from '@/lib/friendly-error';

type Result = {
  processed: number;
  failed: number;
  errors: { slug: string; message: string }[];
};

export function AdminBatchAutoTagButton() {
  const [pending, startTransition] = useTransition();
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const router = useRouter();
  // Tracks whether the click was the "start a run" vs just dismissed
  // overlay so we don't auto-refresh on a stale close.
  const startedAtRef = useRef<number | null>(null);

  function start() {
    if (pending) return;
    setResult(null);
    setFatal(null);
    setOverlayOpen(true);
    startedAtRef.current = Date.now();
    startTransition(async () => {
      try {
        const r = await batchAutoTagAction();
        setResult(r);
        if (r.processed > 0 || r.failed > 0) {
          // `revalidatePath('/')` already ran server-side; this guarantees
          // the in-tab tag chips re-render too (so the just-tagged repos
          // visibly update on the page behind the overlay).
          router.refresh();
        }
      } catch (e) {
        setFatal(friendlyActionError(e));
      }
    });
  }

  function close() {
    setOverlayOpen(false);
  }

  // Esc closes the overlay when not in a hot pending state.
  useEffect(() => {
    if (!overlayOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !pending) close();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlayOpen, pending]);

  const running = pending;
  const done = overlayOpen && !pending;

  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={start}
          disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent focus:outline-none disabled:opacity-50"
          title="扫描所有 4 个 tag 维度全空的 repo,逐个跑 re-suggest LLM 写入 top-1 tag。仅管理员可见。"
        >
          {running ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {running ? '回填中…' : '批量回填(空 tag repo)'}
        </button>
        {result && !overlayOpen && (
          <span
            className="inline-flex items-center gap-2 rounded-md border bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            完成 {result.processed} / 失败 {result.failed}
          </span>
        )}
        {fatal && !overlayOpen && (
          <span
            className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-red-50 px-2 py-0.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
            role="alert"
          >
            <AlertTriangle className="h-3 w-3" />
            {fatal}
          </span>
        )}
      </span>

      {overlayOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 px-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="批量回填进度"
        >
          <div className="w-full max-w-md rounded-lg border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">批量回填进度</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  扫描 4 dim 全空 repo,逐个跑 re-suggest LLM 写 top-1。
                </p>
              </div>
              <button
                type="button"
                onClick={close}
                disabled={running}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none disabled:opacity-30"
                aria-label="关闭"
                title={running ? '运行中无法关闭' : '关闭'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-2 text-sm">
                {running ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    <span>正在回填…(N 个 repo 串行 LLM)</span>
                  </>
                ) : fatal ? (
                  <>
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                    <span>{fatal}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 text-muted-foreground" />
                    <span>回填已完成</span>
                  </>
                )}
              </div>

              {running && (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="回填进度"
                >
                  <div className="h-full w-1/3 animate-pulse bg-foreground/80" />
                </div>
              )}

              {done && result && (
                <div className="space-y-2 rounded-md border bg-muted/30 px-3 py-2 text-sm" aria-live="polite">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>成功 {result.processed}</span>
                    <span className="text-red-700 dark:text-red-400">
                      失败 {result.failed}
                    </span>
                  </div>
                  {result.errors.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground">
                        失败明细({result.errors.length})
                      </summary>
                      <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto font-mono text-muted-foreground">
                        {result.errors.map((e, i) => (
                          <li key={i}>
                            <span className="font-semibold">{e.slug}</span>: {e.message}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={close}
                  disabled={running}
                  className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none disabled:opacity-30"
                >
                  {running ? '运行中…' : '关闭'}
                </button>
              </div>
            </div>

            <p className="mt-4 text-[10px] text-muted-foreground">
              服务端 batchAutoTagAction 串行处理;若 N 较多,耐心等待。
              服务器每写一个 repo 触发 fs-watcher 自动后台保存。
            </p>
          </div>
        </div>
      )}
    </>
  );
}
