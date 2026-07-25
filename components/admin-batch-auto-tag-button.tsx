'use client';

/**
 * UC-04-08 优化升级 #4 / IF-17-01 优化升级 #6 (2026-07-25 flesh) —
 * 共用审核队列外壳的「批量标注」入口(原「批量回填」改名,术语统一),
 * 走 `listBatchAutoTagTargetsAction` + `batchAutoTagStepAction` 这一对
 * server action。队列状态 client-only(`useState`),关闭即结束
 * session,未处理项下次重新扫描(DOD)。
 *
 * 与 UC-16-01 批量纠错走同一外壳(同一行内 queue 视图 + Apply / Skip /
 * Re-read-from-GitHub 按钮),但本组件只渲染批量标注入口;批量纠错的
 * 入口在 `reconcile` 页面挂(IF-19-02)。
 */

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ChevronRight,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import {
  batchAutoTagStepAction,
  listBatchAutoTagTargetsAction,
  type BatchAutoTagStepResult,
} from '@/server/actions/repos';
import { friendlyActionError } from '@/lib/friendly-error';

type StepSummary =
  | { status: 'idle' }
  | { status: 'awaiting'; slug: string }
  | { status: 'applying'; slug: string; refresh: boolean }
  | { status: 'applied'; slug: string; dimsApplied: number; refreshed: boolean }
  | { status: 'skipped'; slug: string }
  | { status: 'failed'; slug: string; message: string; refresh: boolean };

export function AdminBatchAutoTagButton() {
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [slugs, setSlugs] = useState<string[] | null>(null);
  const [cursor, setCursor] = useState(0);
  const [stepState, setStepState] = useState<StepSummary>({ status: 'idle' });
  const [fatal, setFatal] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const router = useRouter();

  // Guard double-open / click-while-pending by disabling the trigger.
  const triggerDisabled = pending || listLoading;

  // Reopen: re-fetch the candidate list every time the overlay opens.
  function open() {
    setOverlayOpen(true);
    setStepState({ status: 'idle' });
    setFatal(null);
    setCursor(0);
    setListLoading(true);
    startTransition(async () => {
      try {
        const r = await listBatchAutoTagTargetsAction();
        setSlugs(r.slugs);
      } catch (e) {
        setFatal(friendlyActionError(e));
      } finally {
        setListLoading(false);
      }
    });
  }

  function close() {
    // Per flesh 「关闭即结束 session,未处理项下次重新扫描」: wipe the
    // client queue, leave any persistence to the server-side list
    // (re-fetched next open).
    setOverlayOpen(false);
    setSlugs(null);
    setCursor(0);
    setStepState({ status: 'idle' });
  }

  function apply(refresh: boolean) {
    if (!slugs || cursor >= slugs.length) return;
    const slug = slugs[cursor];
    setStepState({ status: 'applying', slug, refresh });
    startTransition(async () => {
      try {
        const r: BatchAutoTagStepResult = await batchAutoTagStepAction(slug, {
          refresh,
        });
        if (r.llmError) {
          setStepState({ status: 'failed', slug, message: r.llmError.message, refresh });
        } else {
          setStepState({
            status: 'applied',
            slug,
            dimsApplied: r.dimsApplied,
            refreshed: r.refreshed,
          });
          router.refresh();
        }
      } catch (e) {
        setStepState({
          status: 'failed',
          slug,
          message: friendlyActionError(e),
          refresh,
        });
      }
    });
  }

  function skip() {
    if (!slugs || cursor >= slugs.length) return;
    setStepState({ status: 'skipped', slug: slugs[cursor] });
  }

  function next() {
    setCursor((c) => c + 1);
    setStepState({ status: 'idle' });
  }

  // Esc closes when not in the middle of a server call.
  useEffect(() => {
    if (!overlayOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !pending) close();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlayOpen, pending]);

  const total = slugs?.length ?? 0;
  const done = cursor >= total;
  const currentSlug = !done && slugs ? slugs[cursor] : null;

  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={open}
          disabled={triggerDisabled}
          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent focus:outline-none disabled:opacity-50"
          title="扫描所有 4 个 tag 维度全空的 repo,逐个进审核队列 + 写入 top-1 tag。仅管理员可见。"
        >
          <Sparkles className="h-4 w-4" />
          批量标注
        </button>
      </span>

      {overlayOpen && (
        <QueueOverlay
          total={total}
          cursor={cursor}
          currentSlug={currentSlug}
          stepState={stepState}
          fatal={fatal}
          listLoading={listLoading}
          pending={pending}
          onApply={(refresh) => apply(refresh)}
          onSkip={skip}
          onNext={next}
          onClose={close}
        />
      )}
    </>
  );
}

interface QueueOverlayProps {
  total: number;
  cursor: number;
  currentSlug: string | null;
  stepState: StepSummary;
  fatal: string | null;
  listLoading: boolean;
  pending: boolean;
  onApply: (refresh: boolean) => void;
  onSkip: () => void;
  onNext: () => void;
  onClose: () => void;
}

/**
 * Inline one-repo-at-a-time review UI. Mirrors the spec:
 *   - shows the current repo slug + current step status
 *   - Apply → server applies LLM top-1 (default local cache)
 *   - Re-read GitHub → server pulls GitHub first, then LLM
 *   - Skip → advance cursor without calling
 *   - 关闭 → wipe queue
 * The same shell is reused by IF-19-02 批量纠错 (future component).
 */
function QueueOverlay({
  total,
  cursor,
  currentSlug,
  stepState,
  fatal,
  listLoading,
  pending,
  onApply,
  onSkip,
  onNext,
  onClose,
}: QueueOverlayProps) {
  const done = total > 0 && cursor >= total;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="批量标注审核队列"
    >
      <div className="w-full max-w-md rounded-lg border bg-background p-5 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">批量标注 — 逐个审核</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              队列状态 client-side,关闭即结束 session;未处理项下次重新扫描。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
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
              <span>扫描 4 dim 全空 repo…</span>
            </div>
          ) : (
            <>
              <div className="text-sm">
                进度 <strong className="font-mono">{cursor}</strong> /{' '}
                <strong className="font-mono">{total}</strong>
              </div>

              {!done && currentSlug && stepState.status !== 'idle' && (
                <div className="space-y-1 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                  <div className="flex items-center gap-1 font-mono">
                    <ChevronRight className="h-3 w-3 text-muted-foreground" />
                    <span>{currentSlug}</span>
                  </div>
                  <StepBadge stepState={stepState} />
                </div>
              )}

              {done ? (
                <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                  队列结束,{cursor} 个 repo 已审核。
                </div>
              ) : currentSlug ? (
                stepState.status === 'applied' || stepState.status === 'skipped' ? (
                  <button
                    type="button"
                    onClick={onNext}
                    className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
                  >
                    下一个 →
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onApply(false)}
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
                      onClick={() => onApply(true)}
                      disabled={pending}
                      className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none disabled:opacity-50"
                      title="先拉一次 GitHub 内容再喂给 LLM(走 scraper)"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      重读 GitHub
                    </button>
                    <button
                      type="button"
                      onClick={onSkip}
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
                    ? '当前没有 4 dim 全空的 repo,无需标注。'
                    : '正在准备下一个待审项…'}
                </p>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={pending}
                  className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none disabled:opacity-30"
                >
                  {pending ? '运行中…' : '关闭(队列丢弃)'}
                </button>
              </div>

              <p className="mt-2 text-[10px] text-muted-foreground">
                与 UC-16-01 批量纠错共用此 UI 外壳;每次仅对当前 repo 调一次
                reSuggestTagsAction(可显式刷新 GitHub);写盘前显式确认;中途
                关闭 / 跳过不产生多余 LLM / GitHub 请求。
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function StepBadge({ stepState }: { stepState: StepSummary }) {
  switch (stepState.status) {
    case 'awaiting':
      return null;
    case 'applying':
      return (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          {stepState.refresh ? '拉 GitHub + LLM…' : 'LLM 标注中…'}
        </span>
      );
    case 'applied':
      return (
        <span className="inline-flex items-center gap-1 text-foreground">
          ✓ 已写入 {stepState.dimsApplied} 个 dim
          {stepState.refreshed && (
            <span className="ml-1 text-[10px] text-muted-foreground">
              (含 GitHub 刷新)
            </span>
          )}
        </span>
      );
    case 'skipped':
      return <span className="text-muted-foreground">已跳过</span>;
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300">
          <AlertTriangle className="h-3 w-3" />
          {stepState.message}
        </span>
      );
    default:
      return null;
  }
}
