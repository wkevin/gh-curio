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

  const tree = buildTagTree(taxonomy);

  // Pre-shape the dimension name lookup so the client component doesn't
  // need to receive the raw `dimensions` array (avoids an unused import in
  // the bundle). Falls back to the dimension id if a label is missing.
  const dimensionNames: Record<Dimension, string> = {
    shape: dimensions.find((d) => d.id === 'shape')?.name ?? 'shape',
    modality: dimensions.find((d) => d.id === 'modality')?.name ?? 'modality',
    task: dimensions.find((d) => d.id === 'task')?.name ?? 'task',
    'domain-app': dimensions.find((d) => d.id === 'domain-app')?.name ?? 'domain-app',
  };

  return (
    <div className="mx-auto max-w-screen-2xl px-6 py-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">标签</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            共 {taxonomy.tags.length} 个 tag，分布在 {dimensions.length} 个维度。点击 tag chip
            查看详情，或打开管理器新增 / 删除 tag。
          </p>
        </div>
        {/*
          M13-T1: the taxonomy-manager entry on /tags is the per-tag
          drawer. When `canManageTaxonomy=false`, the entire drawer
          entry is hidden — the page becomes read-only taxonomy browse.
          The `hideAddForm` flag inside the manager is driven by
          `canAddTag` so a writer-manager who can't add still sees the
          prune UI.
        */}
        {ui.canManageTaxonomy && (
          <TaxonomyManager
            taxonomy={taxonomy.tags}
            dimensionNames={dimensionNames}
            hideAddForm={!ui.canAddTag}
          />
        )}
      </div>

      <div className="mt-8 grid gap-8 md:grid-cols-2">
        {tree.map((root) => {
          const dim = dimensions.find((d) => d.id === root.tag.dimension);
          return (
            <div key={`${root.tag.dimension}:${root.tag.slug}`} className="rounded-lg border p-5">
              <div className="flex items-center gap-2">
                <span
                  className="rounded-md px-2 py-0.5 text-xs font-medium"
                  style={{
                    background: `hsl(var(--tag-${root.tag.dimension}) / 0.15)`,
                    color: `hsl(var(--tag-${root.tag.dimension}-fg))`,
                  }}
                >
                  {dim?.name ?? root.tag.dimension}
                </span>
                <h2 className="font-semibold">{root.tag.name}</h2>
              </div>

              <ul className="mt-4 space-y-1 text-sm">
                {renderNode(root, 0)}
              </ul>
            </div>
          );
        })}
      </div>

      <section className="mt-12 rounded-lg border bg-muted/30 p-6 text-sm text-muted-foreground">
        <Link
          href="/"
          className="inline-flex items-center gap-1 rounded-sm font-medium text-foreground hover:underline focus:outline-none"
        >
          返回仓库列表
          <ArrowRight className="h-4 w-4" />
        </Link>
        <p className="mt-2">
          备注：{allNotes.filter((n) => n.hasNote).length} 个 tag 有用户写的笔记。
        </p>
      </section>
    </div>
  );
}

function renderNode(node: ReturnType<typeof buildTagTree>[number], depth: number): React.ReactNode {
  return (
    <li key={`${node.tag.dimension}:${node.tag.slug}`}>
      <div
        className="flex items-center gap-2 py-1"
        style={{ paddingLeft: `${depth * 16}px` }}
      >
        <code className="text-xs">{node.tag.slug}</code>
        <span className="text-muted-foreground">{node.tag.name}</span>
      </div>
      {node.children.length > 0 && (
        <ul>{node.children.map((c) => renderNode(c, depth + 1))}</ul>
      )}
    </li>
  );
}
