import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { listTagNotesAction } from '@/server/actions/tags';
import { listDimensions } from '@/lib/taxonomy';
import { buildTagTree } from '@/lib/taxonomy';
import { loadTaxonomy } from '@/lib/taxonomy';
import { displayDimensionName, displayName as displayTagName } from '@/lib/taxonomy-schema';
import { TaxonomyManager } from '@/components/taxonomy-manager';
import { TagsAdminActions } from '@/components/tags-admin-actions';
import { InlineAddTagForm } from '@/components/inline-add-tag-form';
import { getUiVisibility, isAdminRequest } from '@/lib/ui-visibility';
import type { Dimension } from '@/lib/tag-types';

export default async function TagsPage() {
  const [taxonomy, allNotes, dimensions, ui, isAdmin] = await Promise.all([
    loadTaxonomy(),
    listTagNotesAction(),
    listDimensions(),
    getUiVisibility(),
    isAdminRequest(),
  ]);

  // IF-15-01 polish 步 2: locale-aware dim labels via `displayDimensionName`.
  // Falls back to dimension id if a label is missing entirely.
  const dimensionNames: Record<Dimension, string> = {
    shape: displayDimensionName(dimensions.find((d) => d.id === 'shape') ?? { id: 'shape' }, 'zh'),
    modality: displayDimensionName(dimensions.find((d) => d.id === 'modality') ?? { id: 'modality' }, 'zh'),
    task: displayDimensionName(dimensions.find((d) => d.id === 'task') ?? { id: 'task' }, 'zh'),
    'domain': displayDimensionName(dimensions.find((d) => d.id === 'domain') ?? { id: 'domain' }, 'zh'),
    industry: displayDimensionName(dimensions.find((d) => d.id === 'industry') ?? { id: 'industry' }, 'zh'),
  };

  // Build one tree per dimension so each section shows that dim's tags
  // as a single nested list (rather than 48 separate sections, since
  // most tags currently have `parent: null`).
  const treesByDim = {
    shape: buildTagTree(taxonomy, 'shape'),
    modality: buildTagTree(taxonomy, 'modality'),
    task: buildTagTree(taxonomy, 'task'),
    'domain': buildTagTree(taxonomy, 'domain'),
    industry: buildTagTree(taxonomy, 'industry'),
  } as const;

  // UC-02-04 优化升级 (2026-07-28): 主页面 inline 新增 tag 表单。
  // 列出每个 dim 顶层的 slug 作为「父级」候选,让 path-style 子级填写
  // 更顺手。admin 才渲染 inline 表单(非 admin 完全不出现该按钮)。
  const inlineAddEnabled = ui.canAddTag && isAdmin;
  const parentsByDim: Record<Dimension, Array<{ slug: string; label: string }>> = {
    shape: [],
    modality: [],
    task: [],
    'domain': [],
    industry: [],
  };
  for (const dim of Object.keys(treesByDim) as Dimension[]) {
    parentsByDim[dim] = treesByDim[dim].map((node) => ({
      slug: node.tag.slug,
      label: displayTagName(node.tag, 'zh'),
    }));
  }

  return (
    <div className="mx-auto max-w-screen-xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">标签</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            共 {taxonomy.tags.length} 个 tag，{dimensions.length} 个维度 ·
            {' '}{allNotes.filter((n) => n.hasNote).length} 个 tag 有笔记
          </p>
        </div>
        {/*
          M13-T1 / M13-T2: the taxonomy-manager entry is gated by
          `canManageTaxonomy` for *guests* (non-admin). Authenticated
          admins see the drawer regardless (admins can do anything from
          regular pages — see `lib/ui-visibility.ts:ADMIN_UI_VISIBILITY`).
          The `hideAddForm` flag inside the drawer is still driven by
          `canAddTag` so a writer-manager who can't add still sees the
          prune UI. For admins both flags are effectively true.
        */}
        {ui.canManageTaxonomy && (
          <TaxonomyManager
            taxonomy={taxonomy.tags}
            dimensionNames={dimensionNames}
            hideAddForm={!ui.canAddTag}
          />
        )}
      </div>

      {/* Compact per-dimension tree layout — one section per dimension,
          each with a tight nested list (indent + left-border rail make
          the hierarchy readable without taking real estate). */}
      <div className="mt-8 space-y-8">
        {(Object.keys(treesByDim) as Array<keyof typeof treesByDim>).map((dimId) => {
          const tree = treesByDim[dimId];
          const total = tree.reduce((n, r) => n + countSubtree(r), 0);
          return (
            <section key={dimId}>
              <div className="mb-2 flex items-baseline gap-2">
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider"
                  style={{
                    background: `hsl(var(--tag-${dimId}) / 0.15)`,
                    color: `hsl(var(--tag-${dimId}-fg))`,
                  }}
                >
                  {dimensionNames[dimId]}
                </span>
                <span className="text-xs text-muted-foreground">
                  {total} 个 tag
                </span>
              </div>

              <ul className="border-l border-border pl-3">
                {tree.map((root) => renderNode(root, 0))}
              </ul>

              {inlineAddEnabled && (
                <InlineAddTagForm
                  dimension={dimId}
                  dimensionLabel={dimensionNames[dimId]}
                  parents={parentsByDim[dimId]}
                />
              )}
            </section>
          );
        })}
      </div>

      <div className="mt-10 text-sm text-muted-foreground">
        <Link
          href="/"
          className="inline-flex items-center gap-1 font-medium text-foreground hover:underline focus:outline-none"
        >
          返回仓库列表
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/*
        IF-21-01 / UC-18-01 + UC-16-01: admin-only tag-domain
        actions (currently: tag 体检 / orphan reconcile) live here
        — NOT in global nav. The component is a no-op for
        non-admins, so guests see the same `/tags` page as before
        with zero visual noise.
      */}
      <TagsAdminActions isAdminAuthed={isAdmin} />
    </div>
  );
}

function countSubtree(node: ReturnType<typeof buildTagTree>[number]): number {
  return 1 + node.children.reduce((n, c) => n + countSubtree(c), 0);
}

function renderNode(node: ReturnType<typeof buildTagTree>[number], depth: number): React.ReactNode {
  const indent = depth * 16;
  return (
    <li key={`${node.tag.dimension}:${node.tag.slug}`}>
      <Link
        href={`/tags/${node.tag.dimension}/${node.tag.slug}`}
        className="flex items-baseline gap-2 py-0.5 text-sm hover:underline focus:outline-none"
        style={{ paddingLeft: `${indent}px` }}
      >
        <span
          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
          style={{
            background: `hsl(var(--tag-${node.tag.dimension}) / 0.6)`,
          }}
          aria-hidden
        />
        <span>{displayTagName(node.tag, 'zh')}</span>
        <span className="text-xs text-muted-foreground">{node.tag.slug}</span>
      </Link>
      {node.children.length > 0 && (
        <ul>{node.children.map((c) => renderNode(c, depth + 1))}</ul>
      )}
    </li>
  );
}
