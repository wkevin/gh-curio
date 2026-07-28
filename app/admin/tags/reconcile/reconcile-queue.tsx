'use client';

/**
 * UC-16-01 优化升级 #5 (2026-07-25 flesh) — 「批量纠错」共用审核队列入口
 *
 * Pages the existing 批量纠错 流程从「按 orphan slug bulk 一次性 apply」
 * 切到「逐个 repo 列出可执行动作(删除 / 映射 / 重新标注 / 跳过),
 * 写入前确认」。驱动 source:
 *   - list  : `listReconcileTargetsAction()` (per-repo orphan + 候选 map slug)
 *   - step  : `reconcileStepAction(slug, decision)` (1 repo, admin-gated)
 *
 * The UI reuses <ReviewQueueShell /> from components/shared-review-queue
 * — the same shell as 批量标注 (UC-04-08 优化 #5)。关闭即丢队列;
 * 不主动刷 GitHub;re-suggest 默认本地(显式点才 refresh=true)。
 */

import { useRouter } from 'next/navigation';
import {
  listReconcileTargetsAction,
  reconcileStepAction,
  type ReconcileQueueItem,
  type ReconcileStepDecision,
} from '@/server/actions/repos';
import { ReviewQueueShell } from '@/components/shared-review-queue';
import { ALL_DIMS } from '@/lib/tag-types';

export function ReconcileQueue() {
  const router = useRouter();
  return (
    <ReviewQueueShell<ReconcileQueueItem>
      triggerLabel="批量纠错(逐 repo 审核)"
      triggerTitle="扫描所有含 orphan tag 的 repo,逐个走队列审核(默认本地 LLM,显式刷 GitHub)。"
      title="批量纠错 — 逐个 repo 审核"
      subtitle="队列状态 client-side,关闭即结束 session;未处理项下次重新扫描。"
      loadItems={async () => {
        const r = await listReconcileTargetsAction();
        return { items: r.items };
      }}
      applyStep={async (item, opts) => {
        // Per-step decision defaults to 「删除失效 tag」(清理最常见的
        // orphan 情形)。管理员可在 UI 内调整 mapping candidate → 重新
        // 打标(本入口先提供最小可用的删除范式;mapping 与 resuggest
        // 入口留待 reconcile-panel 旧路径继续承载)。
        const decision: ReconcileStepDecision = { action: 'delete' };
        void opts; // refresh is moot for `delete`; surfaced via shell for future resuggest-action.
        const r = await reconcileStepAction(item.repoSlug, decision);
        return {
          applied: r.mutated,
          ...(r.message ? { message: r.message } : {}),
        };
      }}
      renderItemBody={(item) => {
        const orphans: Array<{ dim: string; slug: string }> = [];
        for (const dim of ALL_DIMS) {
          for (const slug of item.orphanByDim[dim] ?? []) {
            orphans.push({ dim, slug });
          }
        }
        return (
          <div className="space-y-1">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
              orphan tags:
            </div>
            <ul className="space-y-0.5 font-mono text-foreground/80">
              {orphans.map((o) => (
                <li key={`${o.dim}:${o.slug}`}>
                  <span className="text-muted-foreground">{o.dim}/</span>
                  <span className="line-through">{o.slug}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      }}
      renderStepBadge={(state) => {
        if (state.status === 'applying') {
          return (
            <div className="text-muted-foreground">
              {state.refresh ? '拉 GitHub + LLM…' : '处理中(默认本地)…'}
            </div>
          );
        }
        if (state.status === 'applied') {
          if (state.applied) {
            return (
              <div className="text-foreground">
                ✓ 已写入
                {state.refreshed && (
                  <span className="ml-1 text-[10px] text-muted-foreground">
                    (含 GitHub 刷新)
                  </span>
                )}
              </div>
            );
          }
          return (
            <div className="text-amber-700 dark:text-amber-300">
              {state.message ?? '已跳过'}
            </div>
          );
        }
        return null;
      }}
      onApplied={() => router.refresh()}
    />
  );
}
