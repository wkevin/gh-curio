'use client';

/**
 * Shared review-queue shell (2026-07-25 flesh) — used by both the
 * 批量标注 (UC-04-08 优化升级 #5) and 批量纠错 (UC-16-01 优化升级 #5)
 * flows. The shell is intentionally data-agnostic: it owns:
 *   - client-only queue state (`useState`, NOT persisted — close wipes it)
 *   - progress indicator (N / total)
 *   - per-step apply / skip / refresh-from-GitHub buttons
 *   - close-during-run guard
 *
 * The caller hands the shell:
 *   - `loadItems()` — admin-read scan returning one entry per pending repo
 *   - `applyStep(item, opts)` — admin-write single repo, mutating
 *   - `renderItemBody(item)` — inline body describing the current entry
 *     (so 批量标注 shows LLM suggestions, 批量纠错 shows orphan slugs +
 *     mapping candidates).
 *
 * Both call sites share the same `useState`-driven cursor + close-wipes
 * queue + 不主动刷新 GitHub + 写盘前显式 confirm contract.
 */

import { useEffect, useState, useTransition } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Loader2,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { friendlyActionError } from '@/lib/friendly-error';

export interface ReviewQueueItem {
  /** Stable identifier (slug, slug+orphan, etc.) for keying + cursor. */
  id: string;
}

export interface ReviewQueueShellProps<TItem extends ReviewQueueItem> {
  /** Where the trigger button lives + what its label says. */
  triggerLabel: string;
  triggerTitle: string;
  /** Title shown in the queue overlay header. */
  title: string;
  /** Sub-line under the overlay title. */
  subtitle: string;

  /** Admin-read scan: return the per-repo pending items (one item = one
   *  repo to review; cursor advances one item at a time). */
  loadItems: () => Promise<{ items: TItem[] }>;

  /** Admin-write step: apply ONE item; refresh opt mirrors the
   *  IF-17-01 / IF-19-02 同款契约. */
  applyStep: (
    item: TItem,
    opts: { refresh: boolean },
  ) => Promise<{ applied: boolean; message?: string }>;

  /** Body for the current item (LLM suggestions / orphan mapping table /
   *  etc.). Called once per cursor advance. */
  renderItemBody: (item: TItem) => React.ReactNode;

  /** Optional status badge near the current item (LLM 标注中 / 已写入 N 维 / 失败 …). */
  renderStepBadge?: (state: StepState) => React.ReactNode;

  /** Optional callback fired after a successful apply (e.g. router.refresh). */
  onApplied?: () => void;
}

export type StepState =
  | { status: 'idle' }
  | { status: 'applying'; refresh: boolean }
  | { status: 'applied'; applied: boolean; refreshed: boolean; message?: string };

/**
 * Generic Review Queue Shell — drives per-item Apply / Skip / Re-read
 * GitHub. See modules using this:
 *   - components/admin-batch-auto-tag-button.tsx (批量标注 entry)
 *   - app/admin/tags/reconcile/reconcile-queue.tsx (批量纠错 entry)
 */
export function ReviewQueueShell<TItem extends ReviewQueueItem>(
  props: ReviewQueueShellProps<TItem>,
) {
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [items, setItems] = useState<TItem[] | null>(null);
  const [cursor, setCursor] = useState(0);
  const [stepState, setStepState] = useState<StepState>({ status: 'idle' });
  const [fatal, setFatal] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(false);

  const triggerDisabled = pending || listLoading;

  function open() {
    setOverlayOpen(true);
    setStepState({ status: 'idle' });
    setFatal(null);
    setCursor(0);
    setListLoading(true);
    startTransition(async () => {
      try {
        const r = await props.loadItems();
        setItems(r.items);
      } catch (e) {
        setFatal(friendlyActionError(e));
      } finally {
        setListLoading(false);
      }
    });
  }

  function close() {
    // Per flesh 「关闭即结束 session,未处理项下次重新扫描」 — wipe the
    // client queue, leave persistence to the server's next scan.
    setOverlayOpen(false);
    setItems(null);
    setCursor(0);
    setStepState({ status: 'idle' });
  }

  function apply(refresh: boolean) {
    if (!items || cursor >= items.length) return;
    const item = items[cursor];
    setStepState({ status: 'applying', refresh });
    startTransition(async () => {
      try {
        const r = await props.applyStep(item, { refresh });
        setStepState({
          status: 'applied',
          applied: r.applied,
          refreshed: refresh,
          ...(r.message ? { message: r.message } : {}),
        });
        if (r.applied) props.onApplied?.();
      } catch (e) {
        setStepState({
          status: 'applied',
          applied: false,
          refreshed: refresh,
          message: friendlyActionError(e),
        });
      }
    });
  }

  function skip() {
    if (!items || cursor >= items.length) return;
    setStepState({ status: 'applied', applied: false, refreshed: false });
  }

  function next() {
    setCursor((c) => c + 1);
    setStepState({ status: 'idle' });
  }

  useEffect(() => {
    if (!overlayOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !pending) close();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayOpen, pending]);

  const total = items?.length ?? 0;
  const done = total > 0 && cursor >= total;
  const currentItem = !done && items ? items[cursor] : null;

  return (
    <>
      <button
        type="button"
        onClick={open}
        disabled={triggerDisabled}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent focus:outline-none disabled:opacity-50"
        title={props.triggerTitle}
      >
        {props.triggerLabel}
      </button>
      {overlayOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 px-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={props.title}
        >
          <div className="w-full max-w-md rounded-lg border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">{props.title}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{props.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={close}
                disabled={pending}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none disabled:opacity-30"
                aria-label="关闭"
                title={pending ? '运行中无法关闭' : '关闭'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {fatal && (
                <div className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 px-2 py-1 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
                  <AlertTriangle className="h-3 w-3" />
                  <span>{fatal}</span>
                </div>
              )}
              {listLoading ? (
                <div className="flex items-center gap-2 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  <span>扫描中…</span>
                </div>
              ) : (
                <>
                  <div className="text-sm">
                    进度 <strong className="font-mono">{cursor}</strong> /{' '}
                    <strong className="font-mono">{total}</strong>
                  </div>

                  {!done && currentItem && (
                    <div className="space-y-1 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                      <div className="flex items-center gap-1 font-mono">
                        <ChevronRight className="h-3 w-3 text-muted-foreground" />
                        <span>{currentItem.id}</span>
                      </div>
                      {props.renderItemBody(currentItem)}
                      {props.renderStepBadge?.(stepState)}
                    </div>
                  )}

                  {done ? (
                    <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                      队列结束,{cursor} 个 repo 已审核。
                    </div>
                  ) : currentItem ? (
                    stepState.status === 'applied' ? (
                      <button
                        type="button"
                        onClick={next}
                        className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
                      >
                        下一个 →
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => apply(false)}
                          disabled={pending}
                          className="inline-flex items-center gap-1 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
                        >
                          {pending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Save className="h-3.5 w-3.5" />
                          )}
                          应用(默认本地)
                        </button>
                        <button
                          type="button"
                          onClick={() => apply(true)}
                          disabled={pending}
                          className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none disabled:opacity-50"
                          title="先拉一次 GitHub 内容再喂给 LLM(走 scraper)"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          重读 GitHub
                        </button>
                        <button
                          type="button"
                          onClick={skip}
                          disabled={pending}
                          className="inline-flex items-center gap-1 rounded-md border border-dashed px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent focus:outline-none disabled:opacity-50"
                        >
                          跳过
                        </button>
                      </div>
                    )
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {total === 0
                        ? '当前没有待审项。'
                        : '正在准备下一个待审项…'}
                    </p>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={close}
                      disabled={pending}
                      className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none disabled:opacity-30"
                    >
                      {pending ? '运行中…' : '关闭(队列丢弃)'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
