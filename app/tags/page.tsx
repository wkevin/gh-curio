import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { listTagNotesAction } from '@/server/actions/tags';
import { listDimensions } from '@/lib/taxonomy';
import { buildTagTree } from '@/lib/taxonomy';
import { loadTaxonomy } from '@/lib/taxonomy';
import { TaxonomyManager } from '@/components/taxonomy-manager';
import { getUiVisibility } from '@/lib/ui-visibility';
import type { Dimension } from '@/lib/tag-types';

export default async function TagsPage() {
  const [taxonomy, allNotes, dimensions, ui] = await Promise.all([
    loadTaxonomy(),
    listTagNotesAction(),
    listDimensions(),
    getUiVisibility(),
  ]);

  // Pre-shape the dimension name lookup so the client component doesn't
  // need to receive the raw `dimensions` array (avoids an unused import in
  // the bundle). Falls back to the dimension id if a label is missing.
  const dimensionNames: Record<Dimension, string> = {
    shape: dimensions.find((d) => d.id === 'shape')?.name ?? 'shape',
    modality: dimensions.find((d) => d.id === 'modality')?.name ?? 'modality',
    task: dimensions.find((d) => d.id === 'task')?.name ?? 'task',
    'domain-app': dimensions.find((d) => d.id === 'domain-app')?.name ?? 'domain-app',
  };

  // Build one tree per dimension so each section shows that dim's tags
  // as a single nested list (rather than 48 separate sections, since
  // most tags currently have `parent: null`).
  const treesByDim = {
    shape: buildTagTree(taxonomy, 'shape'),
    modality: buildTagTree(taxonomy, 'modality'),
    task: buildTagTree(taxonomy, 'task'),
    'domain-app': buildTagTree(taxonomy, 'domain-app'),
  } as const;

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
        <span>{node.tag.name}</span>
        <span className="text-xs text-muted-foreground">{node.tag.slug}</span>
      </Link>
      {node.children.length > 0 && (
        <ul>{node.children.map((c) => renderNode(c, depth + 1))}</ul>
      )}
    </li>
  );
}
