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
 *
 * IF-15-01 polish 步 4 (2026-07): `tag.parent` was removed — the parent
 * is encoded in the path-style slug's first segment. Tree build now
 * uses `slug.startsWith(parentSlug + '/')` to find direct children.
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
    // IF-15-01 步 4: derive the parent's slug from the path-style slug.
    // Top-level tags have no `/` so the prefix scan skips them.
    const derivedParent = tag.slug.includes('/') ? tag.slug.split('/')[0] : null;
    if (derivedParent) {
      const ancestors = collectAncestorKeys(tag.dimension, tag.slug, bySlug);
      const nearest = ancestors[ancestors.length - 1];
      if (nearest) {
        bySlug.get(nearest)!.children.push(node);
        continue;
      }
      // Orphan: derived parent not in taxonomy. Attach at root with warning.
      console.warn(
        `[tag-tree] tag ${tag.dimension}:${tag.slug} references missing parent "${derivedParent}"; attaching at root`,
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

/**
 * Walk from a tag's full slug upward to find every ancestor key that
 * exists in `bySlug`. Returns the keys in path order from immediate
 * parent up to root. Used by `buildTagTree` to nest a grandchild under
 * its nearest existing ancestor — important when an intermediate
 * ancestor slug doesn't exist (e.g. `a/b/c` when only `a` is defined).
 *
 * IF-15-01 步 4 helper.
 */
function collectAncestorKeys(
  dimension: string,
  slug: string,
  bySlug: Map<string, TagNode>,
): string[] {
  const segments = slug.split('/');
  // Drop the leaf segment — we want parent / grandparent / etc.
  segments.pop();
  const ancestors: string[] = [];
  while (segments.length > 0) {
    const candidate = `${dimension}:${segments.join('/')}`;
    if (bySlug.has(candidate)) ancestors.push(candidate);
    segments.pop();
  }
  return ancestors;
}