import fs from 'node:fs/promises';
import { z } from 'zod';
import yaml from 'js-yaml';
import { taxonomyAbsolutePath, type Dimension } from './path';
import { withFileLock } from './lock';
import { atomicWrite, readFileOrNull } from './frontmatter';
import { childLogger } from './logger';

/** Module-scoped pino child logger for taxonomy events. */
const taxonomyLog = childLogger('taxonomy');

/**
 * Taxonomy: the closed vocabulary of tags the user can apply to repos.
 * Stored as `data/taxonomy.yml` (the single source of truth).
 *
 * Schema design:
 * - 4 dimensions, each with a UI color.
 * - tags[].parent may be a slug string (within the SAME dimension), enabling up to 3 levels.
 * - We validate: a parent must exist; a tag's dimension must match the parent's dimension.
 */

const TagSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'slug must be kebab-case, start with alphanumeric'),
  dimension: z.enum(['shape', 'modality', 'task', 'domain-app']),
  parent: z.string().nullable().default(null),
  name: z.string().min(1),
  description: z.string().optional(),
});

export type Tag = z.infer<typeof TagSchema>;

const DimensionSchema = z.object({
  id: z.enum(['shape', 'modality', 'task', 'domain-app']),
  name: z.string(),
  color: z.string(),
});

export const TaxonomySchema = z.object({
  dimensions: z.array(DimensionSchema).min(1),
  tags: z.array(TagSchema),
});

export type Taxonomy = z.infer<typeof TaxonomySchema>;

/** Tree node for UI rendering. */
export interface TagNode {
  tag: Tag;
  children: TagNode[];
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Load (with simple in-process cache)                                       */
/* ────────────────────────────────────────────────────────────────────────── */

let cache: { mtimeMs: number; data: Taxonomy } | null = null;

/**
 * Load `data/taxonomy.yml` from disk, with an in-process mtime-based cache.
 *
 * - First call (or after the file's mtime changed) → reads + Zod-validates.
 * - Subsequent calls with the same mtime → returns the cached object (no IO).
 * - The cache is process-local; tests use `clearTaxonomyCache()` to reset.
 * - Parent references are validated (orphan → throws, see `validateParentReferences`).
 *
 * @example
 *   const t = await loadTaxonomy();
 *   for (const tag of t.tags) {
 *     if (tag.dimension === 'shape') console.log(tag.slug, '→', tag.name);
 *   }
 *
 *   // In tests:
 *   import { clearTaxonomyCache } from '@/lib/taxonomy';
 *   beforeEach(() => clearTaxonomyCache());
 */
export async function loadTaxonomy(): Promise<Taxonomy> {
  const abs = taxonomyAbsolutePath();
  const stat = await fs.stat(abs);
  if (cache && cache.mtimeMs === stat.mtimeMs) {
    return cache.data;
  }
  const raw = await fs.readFile(abs, 'utf8');
  const parsed = yaml.load(raw);
  const result = TaxonomySchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid taxonomy.yml: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  }
  validateParentReferences(result.data);
  cache = { mtimeMs: stat.mtimeMs, data: result.data };
  return result.data;
}

/** Drop the in-process cache (useful for tests). */
export function clearTaxonomyCache(): void {
  cache = null;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Queries                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

export async function listDimensions(): Promise<Taxonomy['dimensions']> {
  const t = await loadTaxonomy();
  return t.dimensions;
}

export async function listTags(dimension?: Dimension): Promise<Tag[]> {
  const t = await loadTaxonomy();
  return dimension ? t.tags.filter((tag) => tag.dimension === dimension) : t.tags;
}

export async function getTag(dimension: Dimension, slug: string): Promise<Tag | undefined> {
  const t = await loadTaxonomy();
  return t.tags.find((tag) => tag.dimension === dimension && tag.slug === slug);
}

export async function validateTagExists(dimension: Dimension, slug: string): Promise<boolean> {
  return (await getTag(dimension, slug)) !== undefined;
}

/**
 * Build a tree of tags within a dimension (or all dimensions, with dimension-id prefixed).
 * Children are sorted by slug; orphans (parent slug not found) are attached at the root
 * with a console warning. We do NOT silently drop them — that would hide schema drift.
 */
export function buildTagTree(t: Taxonomy, dimension?: Dimension): TagNode[] {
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
      taxonomyLog.warn(
        {
          tag: `${tag.dimension}:${tag.slug}`,
          parent: tag.parent,
        },
        'tag references missing parent; attaching at root',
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

/* ────────────────────────────────────────────────────────────────────────── */
/*  Mutations                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

export type NewTagInput = {
  slug: string;
  dimension: Dimension;
  name: string;
  parent?: string | null;
  description?: string;
};

/** Add a new tag. Refuses duplicates (same dimension+slug). */
export async function addTag(input: NewTagInput): Promise<Tag> {
  return withFileLock(taxonomyAbsolutePath(), async () => {
    const t = await loadTaxonomy();
    if (t.tags.some((tag) => tag.dimension === input.dimension && tag.slug === input.slug)) {
      throw new Error(`Tag already exists: ${input.dimension}:${input.slug}`);
    }
    const newTag: Tag = {
      slug: input.slug,
      dimension: input.dimension,
      parent: input.parent ?? null,
      name: input.name,
      description: input.description,
    };
    if (newTag.parent) {
      const parent = t.tags.find(
        (tag) => tag.dimension === input.dimension && tag.slug === newTag.parent,
      );
      if (!parent) {
        throw new Error(`Parent tag not found in ${input.dimension}: ${newTag.parent}`);
      }
    }
    const updated: Taxonomy = { ...t, tags: [...t.tags, newTag] };
    validateParentReferences(updated);
    const yamlText = yaml.dump(updated, { lineWidth: 100, noRefs: true });
    await atomicWrite(taxonomyAbsolutePath(), yamlText);
    cache = null; // force re-read on next load
    return newTag;
  });
}

/** Remove a tag. Does NOT touch repos that reference it — callers decide. */
export async function removeTag(dimension: Dimension, slug: string): Promise<void> {
  await withFileLock(taxonomyAbsolutePath(), async () => {
    const t = await loadTaxonomy();
    const filtered = t.tags.filter(
      (tag) => !(tag.dimension === dimension && tag.slug === slug),
    );
    if (filtered.length === t.tags.length) {
      throw new Error(`Tag not found: ${dimension}:${slug}`);
    }
    // Reject if any other tag references this one as parent
    const hasDependents = filtered.some(
      (tag) => tag.dimension === dimension && tag.parent === slug,
    );
    if (hasDependents) {
      throw new Error(
        `Cannot remove ${dimension}:${slug} — it is the parent of at least one other tag. Remove the children first.`,
      );
    }
    const yamlText = yaml.dump({ ...t, tags: filtered }, { lineWidth: 100, noRefs: true });
    await atomicWrite(taxonomyAbsolutePath(), yamlText);
    cache = null;
  });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Internals                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

function validateParentReferences(t: Taxonomy): void {
  const known = new Set(t.tags.map((tag) => `${tag.dimension}:${tag.slug}`));
  for (const tag of t.tags) {
    if (tag.parent) {
      const key = `${tag.dimension}:${tag.parent}`;
      if (!known.has(key)) {
        throw new Error(
          `Tag "${tag.dimension}:${tag.slug}" references missing parent "${tag.parent}"`,
        );
      }
      if (tag.parent === tag.slug) {
        throw new Error(`Tag "${tag.dimension}:${tag.slug}" cannot be its own parent`);
      }
    }
  }
}

/** Convenience: read the file directly, used by some tests. */
export async function readTaxonomyRaw(): Promise<string | null> {
  return readFileOrNull(taxonomyAbsolutePath());
}

/** Re-export for convenience. */
export { readFileOrNull };
