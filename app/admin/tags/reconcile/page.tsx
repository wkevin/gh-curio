/**
 * UC-16-01 — `/admin/tags/reconcile` admin tag reconciliation panel.
 *
 * RSC. Admin auth is enforced by `middleware.ts` (UC-09-01), so this
 * page does NOT re-check `isAdminRequest` per-render — the gate lives
 * at the network boundary and the server action under-the-hood does
 * the per-write double-check (defense in depth).
 *
 * Loads the repo scan + merged taxonomy on the server, computes the
 * orphan-aggregation inline (mirrors the action's aggregation block;
 * deliberately not factored out as an exported helper to keep this
 * feature's surface area small), and hands the result to the
 * client-side action panel.
 */
import { listRepos } from '@/lib/repo-store';
import { loadTaxonomy } from '@/lib/taxonomy';
import type { TagBuckets } from '@/lib/frontmatter';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import {
  ReconcilePanel,
  type OrphanDisplay,
} from './reconcile-panel';
import { ReconcileQueue } from './reconcile-queue';
import { FixBucketsPanel } from './fix-buckets-panel';
import { TagDoctorSummary } from './tag-doctor-summary';

export const dynamic = 'force-dynamic';

type Dim = Dimension;

export default async function ReconcilePage() {
  const [repos, taxonomy] = await Promise.all([listRepos(), loadTaxonomy()]);
  const known = new Set(taxonomy.tags.map((t) => t.slug));

  // Inline orphan aggregation. Same logic as the action's block —
  // RSC computes the display data once at render time, then the
  // client posts decisions back to the action. The action
  // recomputes the orphan set itself (the user may have changed
  // repos between render and submit).
  const bySlug: OrphanDisplay['bySlug'] = {};
  for (const r of repos) {
    const tags = r.tags as TagBuckets;
    for (const dim of ALL_DIMS) {
      for (const slug of (tags as Record<Dim, string[]>)[dim]) {
        if (known.has(slug)) continue;
        if (!bySlug[slug]) bySlug[slug] = { dim, repoSlugs: [] };
        if (!bySlug[slug].repoSlugs.includes(r.slug)) {
          bySlug[slug].repoSlugs.push(r.slug);
        }
      }
    }
  }

  const orphanSlugs = Object.keys(bySlug).sort();
  const display: OrphanDisplay = {
    orphanSlugs,
    bySlug,
    knownSlugs: Array.from(known).sort(),
    scannedCount: repos.length,
  };

  return (
    <div className="mx-auto max-w-screen-lg px-6 py-10">
      <header className="mb-4">
        <h1 className="text-2xl font-bold">Tag 对账清理</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          扫 <strong>{display.scannedCount}</strong> 个 repo · 发现{' '}
          <strong className={orphanSlugs.length === 0 ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}>
            {orphanSlugs.length}
          </strong>{' '}
          个 orphan slug(不在当前 taxonomy 内)。每个 orphan 可选 ① 删除 ②
          映射到现存 slug ③ re-suggest 重打标。普通 UI 不暴露此入口。
        </p>
      </header>

      {/* UC-16-01 优化升级 (2026-08-05 flesh): Tag Doctor 主面板的「扫描
          摘要」卡放在最上方,展示 `runTagDoctorScan` 聚合的所有类别
          issue 计数。后续工作把下方 2 个 panel 收敛到同一 <TagDoctorPanel>
          (目前是过渡展示)。 */}
      <TagDoctorSummary />

      {/*
        UC-16-01 优化升级 (2026-07-29 flesh): 「跨维度 tag bucket 修复」面板
        放在最上方 —— 与下面 orphan reconcile 是并列的「tag 完整性」子任务,
        但语义上更轻(无 per-row 决策,一次 apply 完事),先做。
      */}
      <FixBucketsPanel />

      {/*
        UC-16-01 优化升级 #5 (2026-07-25 flesh): 「批量纠错」共用审核队列
        入口 always visible(与 UC-04-08 批量标注 admin 工具栏对称)。
        0 个 orphan 时点击只会显示「队列结束 / 没有待审项」,不报错;
        任何数量 orphan 都可进入 + 写盘前 confirm。
      */}
      <div className="mb-4 rounded-md border bg-muted/40 p-3">
        <p className="text-xs text-muted-foreground">
          队列路径逐个 repo 写入前 confirm(默认本地 LLM,
          显式点「重读 GitHub」才拉)。下方按钮开新弹窗。
        </p>
        <div className="mt-2">
          <ReconcileQueue />
        </div>
      </div>

      {orphanSlugs.length === 0 ? (
        <div className="rounded-md border border-green-300 bg-green-50 p-4 text-sm text-green-900 dark:border-green-800 dark:bg-green-950/40 dark:text-green-200">
          ✅ 当前没有 orphan tag,无需对账(批量纠错队列已就绪,点上方按钮随时进入)。
        </div>
      ) : (
        <ReconcilePanel initial={display} />
      )}
    </div>
  );
}
