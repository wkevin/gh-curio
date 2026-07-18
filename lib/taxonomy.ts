import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import yaml from 'js-yaml';
import { taxonomyAbsolutePath, userTaxonomyAbsolutePath, type Dimension } from './path';
import { withFileLock } from './lock';
import { atomicWrite, readFileOrNull } from './frontmatter';
import { childLogger } from './logger';
import {
  TaxonomySchema,
  type DependencyWhen,
  type DependencyRule,
  displayName as schemaDisplayName,
  validatePathStyleSlug as validatePathStyleSlugInternal,
  derivedParentFromSlug as schemaDerivedParentFromSlug,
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
 * `lib/taxonomy-schema.ts`. Use `displayTagName(tag, locale)` for UI
 * rendering; access `tag.name_i18n[locale]` directly for programmatic use.
 *
 * The legacy `name: string` shim (mirror of `name_i18n.zh`) was removed
 * in 2026-07 — see IF-15-01 polish step 3 in docs/tasks.md. All
 * consumers should use `displayTagName()` or `name_i18n` directly.
 */
export type Tag = SchemaTag;

/**
 * Full taxonomy as exposed by `loadTaxonomy()` — same shape as the
 * schema. Use `Tag[]` (no `name` shim).
 */
export type Taxonomy = SchemaTaxonomy;

/** Tree node for UI rendering. Re-exported from `./tag-tree` so existing
 *  server-side callers (`app/tags/page.tsx`) don't need to change. The
 *  canonical definition lives in `./tag-tree.ts` (client-safe, no fs deps). */
export type { TagNode } from './tag-tree';
export { buildTagTree } from './tag-tree';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Load (with simple in-process cache)                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * In-process taxonomy cache.
 *
 * Keyed by the **dual-source** mtime pair — system file's mtime + user
 * file's mtime (or `null` if the user file is absent). Either side changing
 * invalidates the cache. The cache is process-local; tests use
 * `clearTaxonomyCache()` to reset.
 */
let cache: {
  systemMtimeMs: number;
  userMtimeMs: number | null;
  data: Taxonomy;
} | null = null;

/**
 * Load the merged taxonomy from disk, with an in-process dual-source
 * mtime-based cache (IF-04-10).
 *
 * The taxonomy is read from TWO sources:
 * - `data/taxonomy.yml` (system, shipped, **required**)
 * - `$USER_ROOT/taxonomy.yml` (user, optional — UC-04-07 personal override)
 *
 * Both pass through `mergeTaxonomy()` (IF-04-11) before Zod validation.
 * The cache is invalidated when EITHER file's mtime changes (or when the
 * user file appears/disappears).
 *
 * - First call (or after either source's mtime changed) → reads + merges +
 *   Zod-validates.
 * - Subsequent calls with the same `(systemMtime, userMtime)` pair →
 *   returns the cached object (no IO).
 * - Parent references are validated (orphan → throws, see `validateParentReferences`).
 * - Legacy `name: string` entries are lifted into `name_i18n.zh` (with a
 *   `warn` log line) so the in-memory `Tag` always has both fields.
 * - User file's YAML / Zod errors throw with a path-included message so
 *   the user knows which file is broken.
 *
 * @example
 *   const t = await loadTaxonomy();
 *   for (const tag of t.tags) {
 *     if (tag.dimension === 'shape') console.log(tag.slug, '→', tag.name_i18n.zh);
 *   }
 *
 *   // In tests:
 *   import { clearTaxonomyCache } from '@/lib/taxonomy';
 *   beforeEach(() => clearTaxonomyCache());
 */
export async function loadTaxonomy(): Promise<Taxonomy> {
  const systemAbs = taxonomyAbsolutePath();
  const userAbs = userTaxonomyAbsolutePath();
  const [systemStat, userStat] = await Promise.all([statOrThrow(systemAbs), statOrNull(userAbs)]);
  // `mtimeMs` is `number | bigint` on some Node versions; we always
  // want a number for cache key comparisons.
  const systemMtime = Number(systemStat.mtimeMs);
  const userMtime: number | null = userStat ? Number(userStat.mtimeMs) : null;
  if (
    cache &&
    cache.systemMtimeMs === systemMtime &&
    cache.userMtimeMs === userMtime
  ) {
    return cache.data;
  }
  // Read both files (user is optional; ENOENT → empty user taxonomy).
  const [systemRaw, userRaw] = await Promise.all([
    fs.readFile(systemAbs, 'utf8'),
    userStat ? fs.readFile(userAbs, 'utf8').catch(() => null) : Promise.resolve(null),
  ]);
  const systemParsed = yaml.load(systemRaw);
  // System file is checked-in + CI-clean; `parent:` throws (see migrate).
  const systemMigrated = migrateLegacyTaxonomy(systemParsed, 'system');
  const systemResult = TaxonomySchema.safeParse(systemMigrated);
  if (!systemResult.success) {
    throw new Error(
      `Invalid taxonomy.yml at ${systemAbs}: ${systemResult.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    );
  }
  // User taxonomy (optional): parse but don't validate against the closed
  // schema yet — we want richer shapes (e.g. `disabledDeps`) plus the same
  // fields. We validate the MERGED result instead so a partial user file
  // can supplement the system one without restating every dimension.
  let userPartial: Partial<SchemaTaxonomy> = {};
  if (userRaw != null) {
    try {
      const userParsed = yaml.load(userRaw);
      if (userParsed == null || typeof userParsed !== 'object') {
        throw new Error('top-level value must be a mapping');
      }
      // User file is hand-edited and may still carry legacy `name:` or
      // `parent:` from before IF-15-01 — strip them with a one-line
      // warn each (don't throw; the user already sees this as a
      // configuration file they manage).
      const userMigrated = migrateLegacyTaxonomy(userParsed, 'user');
      userPartial = userMigrated as Partial<SchemaTaxonomy>;
    } catch (err) {
      throw new Error(
        `Invalid user taxonomy.yml at ${userAbs}: ${(err as Error).message}`,
      );
    }
  }
  const merged = mergeTaxonomy(systemResult.data, userPartial);
  const mergedResult = TaxonomySchema.safeParse(merged);
  if (!mergedResult.success) {
    throw new Error(
      `Merged taxonomy invalid (system + user): ${mergedResult.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    );
  }
  validateParentReferences(mergedResult.data);
  const data: Taxonomy = mergedResult.data;
  cache = {
    systemMtimeMs: systemMtime,
    userMtimeMs: userMtime,
    data,
  };
  return data;
}

/**
 * `fs.stat` that throws with an absolute-path hint. Used by `loadTaxonomy`
 * — the system taxonomy is required and a missing file must surface clearly.
 */
async function statOrThrow(abs: string): Promise<Awaited<ReturnType<typeof fs.stat>>> {
  try {
    return await fs.stat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Required taxonomy file missing: ${abs}`);
    }
    throw err;
  }
}

/**
 * `fs.stat` that returns `null` when the file is missing. Used by
 * `loadTaxonomy` for the optional user-override file.
 */
async function statOrNull(abs: string): Promise<Awaited<ReturnType<typeof fs.stat>> | null> {
  try {
    return await fs.stat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

/**
 * Lift legacy fields out of the raw taxonomy YAML before Zod validation.
 * Two migrations are still active (2026-07):
 *
 *  1. `name: string` → `name_i18n.zh` (preserves single-locale entries
 *     that pre-date the multi-locale upgrade; warns so the user is
 *     nudged toward populating `name_i18n.en` too).
 *  2. `parent: <slug>` → strip (IF-15-01 polish 步 4). The parent is
 *     now derived from the path-style slug's first segment, so the
 *     `parent` field is redundant. We strip it from the user-override
 *     file with a one-line warn — strict mode is reserved for the
 *     system file (where presence indicates the user forgot to
 *     migrate after pulling new code). The non-destructive behavior
 *     here means users can still load old `$USER_ROOT/taxonomy.yml`
 *     files without manual editing.
 *
 * The migration is in-memory only — we never rewrite the on-disk
 * file. A separate step (or the next write) will save it in the new
 * shape.
 */
function migrateLegacyTaxonomy(raw: unknown, source: 'system' | 'user'): unknown {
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
    // IF-15-01 polish 步 4: system file is checked-out + CI-clean —
    // `parent:` would mean a stale committed file; fail loudly.
    // User file is hand-edited; gracefully strip with a warn so old
    // configurations still load.
    if ('parent' in tag) {
      if (source === 'system') {
        throw new Error(
          `System taxonomy.yml contains a legacy \`parent:\` field on tag ` +
            `${tag.slug ?? '(unknown)'}. Hierarchy is now encoded in the path-style ` +
            `slug (e.g. \`ocr/scene-text\`); please edit data/taxonomy.yml to remove ` +
            `all \`parent:\` lines.`,
        );
      }
      taxonomyLog.warn(
        { slug: tag.slug, dimension: tag.dimension },
        'user taxonomy tag uses legacy `parent` field; stripping. Hierarchy is derived from the path-style slug now.',
      );
      delete (tag as Record<string, unknown>).parent;
    }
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
      // Drop the legacy top-level `name` so the strict Zod schema
      // doesn't reject it as an unknown key. The lift happens above;
      // the delete is what keeps the in-memory view in sync with the
      // single-source-of-truth `name_i18n.zh` shape.
      delete (tag as Record<string, unknown>).name;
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
   *  are optional. */
  name_i18n?: Partial<Record<Locale, string>>;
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
    // IF-15-01 polish 步 4: parent is derived from the slug's first
    // segment (`ocr/scene-text` → parent `ocr`). Top-level tags (no
    // `/` in slug) have no parent. If a parent segment exists we still
    // validate it's a real tag in the same dimension — same integrity
    // guarantee as before, just derived not stored.
    const derivedParent = derivedParentFromSlug(input.slug);
    const newTag: Tag = {
      slug: input.slug,
      dimension: input.dimension,
      name_i18n: nameI18n,
      description: input.description,
    };
    if (derivedParent) {
      const parent = t.tags.find(
        (tag) => tag.dimension === input.dimension && tag.slug === derivedParent,
      );
      if (!parent) {
        throw new Error(`Parent tag not found in ${input.dimension}: ${derivedParent}`);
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

/** IF-15-01 polish 步 4: extract the IMMEDIATE parent slug from a
 *  path-style slug. `ocr/scene-text` → `ocr`; `a/b/c/d` → `a/b/c`;
 *  `lib` → `null`. Uses the LAST `/` so a depth-N chain can be walked
 *  upward one segment at a time. */
export function derivedParentFromSlug(slug: string): string | null {
  return schemaDerivedParentFromSlug(slug);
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
    // Reject if any other tag references this one as parent. With
    // IF-15-01 步 4 the relationship is encoded in slug prefix — a
    // dependent is any tag whose slug starts with `slug + '/'`.
    const hasDependents = filtered.some(
      (tag) => tag.dimension === dimension && tag.slug !== slug && tag.slug.startsWith(slug + '/'),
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
    // IF-15-01 步 4: parent is derived from slug's first segment.
    const derived = derivedParentFromSlug(tag.slug);
    if (derived) {
      const key = `${tag.dimension}:${derived}`;
      if (!known.has(key)) {
        throw new Error(
          `Tag "${tag.dimension}:${tag.slug}" references missing parent "${derived}" (derived from path-style slug first segment)`,
        );
      }
      if (derived === tag.slug) {
        // `tag.slug.startsWith(tag.slug + '/')` can never be true, so
        // this branch is unreachable for path-style slugs — but kept
        // as a defense-in-depth check.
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

/* `compareByParentPath` / `sortByParentPath` are defined in
 * `taxonomy-schema.ts` (client-safe — no `node:fs`) so client
 * components can import them directly without dragging the server-only
 * taxonomy loader into their bundle. Re-exported here for ergonomic
 * server-side callers. */

/** Re-export `compareByParentPath` for server-side callers. */
export { compareByParentPath, sortByParentPath } from './taxonomy-schema';

/* ────────────────────────────────────────────────────────────────────────── */
/*  IF-04-11 — merge (system + user override)                                 */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Shape of the USER-side taxonomy YAML (`$USER_ROOT/taxonomy.yml`).
 *
 * Same as `Taxonomy` PLUS a top-level `disabledDeps: string[]` array —
 * list of dependency-rule hashes (computed by `hashDependencyWhen()`) that
 * the user wants to suppress from the system default. All other fields
 * are partial / optional — the loader only consults the user file for
 * the differences.
 *
 * We accept `unknown` values in YAML and rely on Zod to surface problems
 * at merge time; the per-section helpers below (`mergeTags`,
 * `mergeDimensions`) only operate on the parts that ARE present.
 */
export interface UserTaxonomyPartial {
  dimensions?: SchemaTaxonomy['dimensions'];
  tags?: SchemaTaxonomy['tags'];
  dependencies?: DependencyRule[];
  disabledDeps?: string[];
}

/**
 * IF-04-11 — merge the system-default taxonomy with a (partial) user
 * override into one canonical `Taxonomy`.
 *
 * Rules (see `docs/add.md §DA-18` + `docs/tasks.md §IF-04-11`):
 *
 * - **tags**: union of the two `tags[]` arrays. When a tag with the same
 *   `(dimension, slug)` appears in both, the user entry wins entirely
 *   (replaces all fields). Different slugs / dims are appended.
 * - **dimensions**: union, with the user entry overriding `name` and
 *   `color` on a matching `id` (so a user can rename `shape` → `形态`
 *   to localize without losing the system's `color: blue`).
 * - **dependencies**: deduplicated by `hashDependencyWhen(rule.when)`.
 *   Any `hash` listed in `user.disabledDeps` is filtered out of the
 *   system list first, then the user's own deps are appended at the
 *   end (deterministic order, helpful for diffs).
 *
 * Pure function: same inputs → same output. The caller is responsible
 * for re-validating the merged structure against `TaxonomySchema` and
 * for re-checking parent references (already done by `loadTaxonomy`).
 */
export function mergeTaxonomy(
  system: SchemaTaxonomy,
  user: UserTaxonomyPartial,
): SchemaTaxonomy {
  // ── tags ──────────────────────────────────────────────────────────────
  const userTagIndex = new Map<string, number>();
  for (const t of user.tags ?? []) {
    userTagIndex.set(`${t.dimension}:${t.slug}`, 1);
  }
  const seen = new Set<string>();
  const mergedTags: SchemaTag[] = [];
  for (const t of system.tags) {
    const key = `${t.dimension}:${t.slug}`;
    if (userTagIndex.has(key)) {
      // Skip — the user entry will be appended below.
      seen.add(key);
      continue;
    }
    mergedTags.push(t);
    seen.add(key);
  }
  for (const t of user.tags ?? []) {
    mergedTags.push(t);
    seen.add(`${t.dimension}:${t.slug}`);
  }

  // ── dimensions ────────────────────────────────────────────────────────
  const dimMap = new Map(system.dimensions.map((d) => [d.id, { ...d }] as const));
  for (const d of user.dimensions ?? []) {
    const existing = dimMap.get(d.id);
    if (existing) {
      // IF-15-01 polish 步 2: prefer user override's name_i18n (or legacy name)
      // so a user can localize the dimension label without losing it.
      dimMap.set(d.id, {
        id: existing.id,
        ...(d.name_i18n ? { name_i18n: d.name_i18n } : {}),
        ...(d.name ? { name: d.name } : {}),
      });
    } else {
      dimMap.set(d.id, d);
    }
  }
  const mergedDims = Array.from(dimMap.values());

  // ── dependencies (system − disabledDeps) ∪ user ──────────────────────
  const disabled = new Set(user.disabledDeps ?? []);
  const ruleSeen = new Set<string>();
  const mergedDeps: DependencyRule[] = [];
  for (const r of system.dependencies ?? []) {
    const h = hashDependencyWhen(r.when);
    if (ruleSeen.has(h)) continue;
    if (disabled.has(h)) {
      taxonomyLog.debug(
        { hash: h },
        'taxonomy dependency disabled by user (hash in disabledDeps)',
      );
      continue;
    }
    mergedDeps.push(r);
    ruleSeen.add(h);
  }
  for (const r of user.dependencies ?? []) {
    const h = hashDependencyWhen(r.when);
    if (ruleSeen.has(h)) continue;
    mergedDeps.push(r);
    ruleSeen.add(h);
  }

  return {
    dimensions: mergedDims,
    tags: mergedTags,
    dependencies: mergedDeps,
  };
}

/**
 * Stable hash of a dependency rule's `when` clause.
 *
 * Algorithm: sort the keys deterministically (so `{dim, op, values}` and
 * `{values, op, dim}` produce the same hash) → JSON.stringify → SHA-1 →
 * first 12 hex chars. 12 chars = 48 bits ≈ 2^48 → collision-free for
 * thousands of rules in practice; humans can still paste the hash into
 * `disabledDeps` and the YAML stays readable.
 *
 * Pure function. No fs.
 *
 * @example
 *   hashDependencyWhen({ dim: 'shape', op: 'in', values: ['lib', 'framework'] })
 *   // → '8f3a1c0d9e2b' (or whatever — pinned by the YAML content)
 */
export function hashDependencyWhen(when: DependencyWhen): string {
  const sortedKeys = Object.keys(when).sort();
  const sortedObj: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    const v = (when as unknown as Record<string, unknown>)[k];
    if (Array.isArray(v)) sortedObj[k] = [...v].sort();
    else sortedObj[k] = v;
  }
  const json = JSON.stringify(sortedObj);
  return crypto.createHash('sha1').update(json).digest('hex').slice(0, 12);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  IF-13-01 — getParentPath()                                                */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * IF-13-01 / UC-13-01 — render the path-style slug for a child tag, with
 * the parent's slug prepended (1 level deep). Top-level tags
 * (`parent === null`) and tags whose parent can't be located return the
 * bare slug so the chip never breaks mid-string.
 *
 * O(n) over the taxonomy's `tags[]` (called once per chip render; n is
 * the closed vocabulary — a few dozen entries — so a `Map` index would
 * be premature).
 *
 * Pure function. Safe for both server and client.
 *
 * @example
 *   const t = await loadTaxonomy();
 *   getParentPath(t, 'task', 'scene-text');     // → 'ocr/scene-text'
 *   getParentPath(t, 'task', 'ocr');            // → 'ocr'  (parent=null)
 *   getParentPath(t, 'task', 'nonexistent');    // → 'nonexistent'
 */
export function getParentPath(t: Taxonomy, dimension: Dimension, slug: string): string {
  // IF-15-01 步 4: parent is encoded in the slug itself, so the
  // "parent path" is just the slug. Kept as a function for backward
  // compatibility with IF-13-01 callers (TagChip, etc.).
  return slug;
}
