import fs from 'node:fs/promises';
import yaml from 'js-yaml';
import { taxonomyAbsolutePath, type Dimension } from './path';
import { withFileLock } from './lock';
import { atomicWrite, readFileOrNull } from './frontmatter';
import { childLogger } from './logger';
import {
  TaxonomySchema,
  displayName as schemaDisplayName,
  validatePathStyleSlug as validatePathStyleSlugInternal,
  type Tag as SchemaTag,
  type Taxonomy as SchemaTaxonomy,
  type Locale,
} from './taxonomy-schema';

/** Module-scoped pino child logger for taxonomy events. */
const taxonomyLog = childLogger('taxonomy');

/**
 * Taxonomy: the closed vocabulary of tags the user can apply to repos.
 * Stored as `data/taxonomy.yml` (the single source of truth).
 *
 * Schema design (M11-T3):
 * - 4 dimensions, each with a UI color.
 * - tags[].slug is **path-style** (e.g. `lib` / `lib/cli` / `lib/cli/parser`).
 *   The 4 dimensions form the top-level namespace; the same slug can
 *   appear under different dims.
 * - tags[].name_i18n carries multi-locale display names (zh required,
 *   en optional, more locales free-form). The legacy top-level `name`
 *   is still tolerated on read (lifted to `name_i18n.zh` with a warn
 *   log) so the on-disk YAML doesn't have to be migrated in lockstep.
 * - tags[].parent is a path-style slug within the SAME dimension
 *   (validated by `validateParentReferences`).
 *
 * This module re-exports the public surface from `lib/taxonomy-schema.ts`
 * (Zod schema + display helper) so existing call sites — server actions,
 * server components, tests — keep working without an import rewrite.
 */

export {
  TaxonomySchema,
  displayName as displayTagName,
  LOCALES,
  isLocale,
  validatePathStyleSlug,
  PATH_STYLE_SLUG_RE,
  MAX_SLUG_DEPTH,
} from './taxonomy-schema';
export type { Locale } from './taxonomy-schema';

/**
 * In-memory `Tag` shape. Identical to the Zod-inferred type from
 * `lib/taxonomy-schema.ts` PLUS a legacy `name: string` shim that
 * mirrors `name_i18n.zh` — kept so the rest of the codebase can keep
 * reading `tag.name` without a sweeping refactor. New code should
 * use `displayTagName(tag, locale)` or `tag.name_i18n[locale]`
 * directly.
 */
export interface Tag extends SchemaTag {
  /** @deprecated Use `name_i18n.zh` (or `displayTagName(tag, locale)`) instead.
   *  Always present in the in-memory view; set to `name_i18n.zh` by the loader. */
  name: string;
}

/**
 * Full taxonomy as exposed by `loadTaxonomy()` — same shape as the
 * schema, just typed with the legacy `name` shim so the rest of the
 * codebase can read `tag.name` without a sweeping refactor.
 */
export interface Taxonomy extends Omit<SchemaTaxonomy, 'tags'> {
  tags: Tag[];
}

/** Tree node for UI rendering. Re-exported from `./tag-tree` so existing
 *  server-side callers (`app/tags/page.tsx`) don't need to change. The
 *  canonical definition lives in `./tag-tree.ts` (client-safe, no fs deps). */
export type { TagNode } from './tag-tree';
export { buildTagTree } from './tag-tree';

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
 * - Legacy `name: string` entries are lifted into `name_i18n.zh` (with a
 *   `warn` log line) so the in-memory `Tag` always has both fields.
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
  const migrated = migrateLegacyTaxonomy(parsed);
  const result = TaxonomySchema.safeParse(migrated);
  if (!result.success) {
    throw new Error(
      `Invalid taxonomy.yml: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  }
  validateParentReferences(result.data);
  const data = withLegacyNameShim(result.data);
  cache = { mtimeMs: stat.mtimeMs, data };
  return data;
}

/**
 * Lift the legacy top-level `name: string` field into `name_i18n.zh`,
 * leaving the new structure in place. The function also stamps
 * `name_i18n.en` only if the legacy file had a `name_en` style key,
 * which it doesn't today; the loader's `warn` log covers that case.
 *
 * The migration is non-destructive — we don't touch the on-disk file
 * (a separate manual step can rewrite it later if desired).
 */
function migrateLegacyTaxonomy(raw: unknown): unknown {
  if (raw == null || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.tags)) return raw;
  const migratedTags: unknown[] = [];
  for (const t of obj.tags) {
    if (t == null || typeof t !== 'object') {
      migratedTags.push(t);
      continue;
    }
    const tag = { ...(t as Record<string, unknown>) };
    if (typeof tag.name === 'string' && tag.name.length > 0) {
      if (tag.name_i18n == null || typeof tag.name_i18n !== 'object') {
        tag.name_i18n = { zh: tag.name };
        taxonomyLog.warn(
          { slug: tag.slug, dimension: tag.dimension },
          'taxonomy tag uses legacy `name` field; lifting to name_i18n.zh. Add name_i18n.zh + name_i18n.en to taxonomy.yml to silence this warning.',
        );
      } else {
        const ni = { ...(tag.name_i18n as Record<string, unknown>) };
        if (ni.zh == null) ni.zh = tag.name;
        tag.name_i18n = ni;
      }
    }
    // If the file already has name_i18n but no `zh`, that's a config
    // error — the schema will reject it and the user will see a clear
    // message. We only migrate the legacy `name` form here.
    if (tag.name_i18n != null && typeof tag.name_i18n === 'object') {
      const ni = tag.name_i18n as Record<string, unknown>;
      const locales = Object.keys(ni);
      const hasZh = locales.includes('zh');
      if (!hasZh && locales.length > 0) {
        taxonomyLog.warn(
          { slug: tag.slug, dimension: tag.dimension, locales },
          'taxonomy tag name_i18n is missing `zh`; falling back to `en` at load time. Add a `zh` key to keep the primary-locale invariant.',
        );
      }
    }
    migratedTags.push(tag);
  }
  return { ...obj, tags: migratedTags };
}

/** Decorate the validated taxonomy with the legacy `tag.name` shim so
 *  existing call sites that read `tag.name` keep compiling. The shim
 *  resolves to `name_i18n.zh` (or `name_i18n.en` as a last resort). */
function withLegacyNameShim(t: SchemaTaxonomy): Taxonomy {
  const shim: Tag[] = t.tags.map((tag) => {
    const name =
      tag.name_i18n.zh ??
      tag.name_i18n.en ??
      (Object.values(tag.name_i18n).find((v) => typeof v === 'string' && v.length > 0) as
        | string
        | undefined) ??
      tag.slug;
    return { ...tag, name };
  });
  return { ...t, tags: shim };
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

/* ────────────────────────────────────────────────────────────────────────── */
/*  Mutations                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

export type NewTagInput = {
  slug: string;
  dimension: Dimension;
  /** Multi-locale display names. `zh` is required; `en` and other locales
   *  are optional. Legacy `name` callers pass it through as `name_i18n.zh`. */
  name_i18n?: Partial<Record<Locale, string>>;
  /** @deprecated use `name_i18n.zh` instead. Lifted to `name_i18n.zh` at write time. */
  name?: string;
  parent?: string | null;
  description?: string;
};

/** Add a new tag. Refuses duplicates (same dimension+slug). */
export async function addTag(input: NewTagInput): Promise<Tag> {
  // Reject malformed slugs up front so callers see a clear message
  // before any fs work. Path-style is the M11-T3 contract; see
  // `taxonomy-schema.ts:validatePathStyleSlug`.
  const slugError = validatePathStyleSlugInternal(input.slug);
  if (slugError) {
    throw new Error(slugError);
  }
  return withFileLock(taxonomyAbsolutePath(), async () => {
    const t = await loadTaxonomy();
    if (t.tags.some((tag) => tag.dimension === input.dimension && tag.slug === input.slug)) {
      throw new Error(`Tag already exists: ${input.dimension}:${input.slug}`);
    }
    const nameI18n = normalizeNameI18nInput(input);
    if (nameI18n.zh == null) {
      throw new Error('Tag name is required (name_i18n.zh or legacy `name`)');
    }
    const newTag: Tag = {
      slug: input.slug,
      dimension: input.dimension,
      parent: input.parent ?? null,
      name_i18n: nameI18n,
      description: input.description,
      name: nameI18n.zh,
    };
    if (newTag.parent) {
      const parent = t.tags.find(
        (tag) => tag.dimension === input.dimension && tag.slug === newTag.parent,
      );
      if (!parent) {
        throw new Error(`Parent tag not found in ${input.dimension}: ${newTag.parent}`);
      }
    }
    const updated: SchemaTaxonomy = { ...t, tags: [...t.tags, newTag] };
    validateParentReferences(updated);
    const yamlText = yaml.dump(updated, { lineWidth: 100, noRefs: true });
    await atomicWrite(taxonomyAbsolutePath(), yamlText);
    cache = null; // force re-read on next load
    return newTag;
  });
}

/** Convert a `NewTagInput` (which may use the legacy `name` field) into a
 *  fully-populated `name_i18n` object. Trims whitespace; drops empty
 *  entries; the caller is responsible for ensuring `zh` is present. */
function normalizeNameI18nInput(input: NewTagInput): Tag['name_i18n'] {
  const out: Record<string, string> = {};
  if (input.name_i18n) {
    for (const [k, v] of Object.entries(input.name_i18n)) {
      if (typeof v === 'string' && v.trim().length > 0) out[k] = v.trim();
    }
  }
  if (input.name && input.name.trim().length > 0 && out.zh == null) {
    out.zh = input.name.trim();
  }
  return out as Tag['name_i18n'];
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

function validateParentReferences(t: SchemaTaxonomy): void {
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

/** Re-export `displayName` for convenience. */
export { schemaDisplayName as displayName };
