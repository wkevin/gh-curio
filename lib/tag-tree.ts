/**
 * Pure taxonomy-tree builder. Extracted from `lib/taxonomy.ts` so it can be
 * imported by client components without dragging in `node:fs` /
 * `proper-lockfile` (which `lib/taxonomy.ts` transitively depends on for
 * load/list/add/remove operations).
 *
 * Only structural data types (`Taxonomy`, `Tag`) are referenced here, via
 * TYPE-only imports — those are erased at compile time and never pull the
 * taxonomy runtime module into the client bundle.
 *
 * Orphan warnings use `console.warn` (was `pino.childLogger` in taxonomy.ts)
 * because pino is server-only and `console` works in both environments. The
 * orphan case is rare (only happens when taxonomy.yml drifts) and a
 * client-side console warning is acceptable.
 */
import type { ClientTag as Tag, Taxonomy } from './taxonomy-schema';

export interface TagNode {
  tag: Tag;
  children: TagNode[];
}

/**
 * Build a tree of tags within a dimension (or all dimensions, with dimension-id
 * prefixed). Children are sorted by slug. Orphans (parent slug declared but not
 * found) are attached at the root with a `console.warn` so schema drift is
 * surfaced but not silently dropped.
 */
export function buildTagTree(t: Taxonomy, dimension?: Tag['dimension']): TagNode[] {
  const tags = dimension ? t.tags.filter((tag) => tag.dimension === dimension) : t.tags;
  const bySlug = new Map<string, TagNode>();
  for (const tag of tags) {
    bySlug.set(`${tag.dimension}:${tag.slug}`, { tag, children: [] });
  }
  const roots: TagNode[] = [];
  for (const tag of tags) {
    const node = bySlug.get(`${tag.dimension}:${tag.slug}`)!;
    if (tag.parent) {
      const parent = bySlug.get(`${tag.dimension}:${tag.parent}`);
      if (parent) {
        parent.children.push(node);
        continue;
      }
      // Orphan: parent slug declared but not in taxonomy. Attach at root with a warning.
      console.warn(
        `[tag-tree] tag ${tag.dimension}:${tag.slug} references missing parent "${tag.parent}"; attaching at root`,
      );
    }
    roots.push(node);
  }
  const sortRec = (nodes: TagNode[]) => {
    nodes.sort((a, b) => a.tag.slug.localeCompare(b.tag.slug));
    nodes.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return roots;
}