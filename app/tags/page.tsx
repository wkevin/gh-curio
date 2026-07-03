import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { listTagNotesAction } from '@/server/actions/tags';
import { listDimensions } from '@/lib/taxonomy';
import { buildTagTree } from '@/lib/taxonomy';
import { loadTaxonomy } from '@/lib/taxonomy';

export default async function TagsPage() {
  const [taxonomy, allNotes, dimensions] = await Promise.all([
    loadTaxonomy(),
    listTagNotesAction(),
    listDimensions(),
  ]);

  const tree = buildTagTree(taxonomy);

  return (
    <div className="mx-auto max-w-screen-2xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Tags</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {taxonomy.tags.length} tags across {dimensions.length} dimensions. Tag details (M6)
        coming soon — for now this is a read-only tree.
      </p>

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
                    color: `hsl(var(--tag-${root.tag.dimension}))`,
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
          Back to repos
          <ArrowRight className="h-4 w-4" />
        </Link>
        <p className="mt-2">
          Note: {allNotes.filter((n) => n.hasNote).length} tag(s) have user-written notes.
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
