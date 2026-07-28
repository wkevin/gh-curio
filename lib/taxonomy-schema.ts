import { z } from 'zod';

/**
 * Zod schemas for `data/taxonomy.yml` (M11-T3 upgrade).
 *
 * Two changes from the M11-T1 schema (still living in `lib/taxonomy.ts`):
 *
 * 1. **path-style slug.** A tag's `slug` can now contain `/` separators
 *    describing up to 3 levels of hierarchy. The 4 dimensions
 *    (`shape` / `modality` / `task` / `domain-app`) remain the top-level
 *    namespace, so `shape/lib` and `task/lib` can coexist. Regex:
 *    `^[a-z0-9-]+(\/[a-z0-9-]+)*$`.
 *
 * 2. **multi-locale `name_i18n`.** Tags carry a `name_i18n: Record<Locale, string>`
 *    map keyed by locale. `zh` is the primary / fallback locale, `en` is
 *    optional but expected. The legacy top-level `name: string` is
 *    still accepted at load time for back-compat with YAML files that
 *    pre-date this change (the loader lifts it into `name_i18n.zh` and
 *    warns).
 *
 * `lib/taxonomy.ts:loadTaxonomy` does the migration step; the schemas
 * here are intentionally strict and accept only the new shape (so any
 * field-level issues surface as Zod errors during CI / a fresh load).
 *
 * Why a separate file? `lib/taxonomy.ts` pulls in `node:fs` /
 * `proper-lockfile` for the file-lock-and-write code path. Schemas are
 * pure data and should be importable by tests, server actions, and the
 * upcoming M11-T4 path helper without dragging fs into a client bundle.
 */

export const LOCALES = ['zh', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export function isLocale(s: string): s is Locale {
  return (LOCALES as readonly string[]).includes(s);
}

/** Path-style slug regex. Each segment: `[a-z0-9-]+` (no leading/trailing
 *  `-`); segments joined by exactly one `/`; no leading/trailing slash;
 *  no consecutive slashes; no `.` segments (prevents `..` traversal). */
export const PATH_STYLE_SLUG_RE = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

/** Maximum allowed path depth (counted by `/`). 3 → 4 levels. */
export const MAX_SLUG_DEPTH = 3;

/**
 * Derive a tag's parent slug from its path-style slug: the substring before
 * the last `/`, or `null` for a top-level slug. Pure — lives here (not in
 * `lib/taxonomy.ts`, which imports `node:os` via `lib/path.ts`) so
 * client-reachable modules like `lib/taxonomy-move.ts` can use it without
 * dragging `node:*` into the browser bundle.
 */
export function derivedParentFromSlug(slug: string): string | null {
  const idx = slug.lastIndexOf('/');
  return idx === -1 ? null : slug.slice(0, idx);
}

/**
 * Validate a slug is path-style. Returns an error message if invalid,
 * `null` if OK. Used by the `addTag` server action and the front-end
 * form to surface a friendly message before the round-trip.
 *
 * Errors are mapped from the regex to Chinese hints the UI can show
 * verbatim. Keep these in sync with the form's hint copy.
 */
export function validatePathStyleSlug(slug: string): string | null {
  if (!slug) return 'Slug 不能为空';
  if (slug !== slug.trim()) return 'Slug 首尾不能有空白';
  if (slug.startsWith('/') || slug.endsWith('/')) return 'Slug 不能以 / 开头或结尾';
  if (slug.includes('//')) return 'Slug 不能包含连续的 /';
  // Reject `..` segments explicitly — the regex above already refuses
  // them, but the message is friendlier.
  if (slug.split('/').some((seg) => seg === '.' || seg === '..')) {
    return 'Slug 段不能是 "." 或 ".."';
  }
  // Chinese / non-ASCII characters → reject.
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7F]/.test(slug)) return 'Slug 只能包含 ASCII（a-z、0-9、-、/）';
  if (!PATH_STYLE_SLUG_RE.test(slug)) {
    return 'Slug 格式无效，应为 path-style（小写字母 / 数字 / 连字符 / 斜杠层级）';
  }
  const depth = slug.split('/').length - 1;
  if (depth > MAX_SLUG_DEPTH) {
    return `Slug 最多 ${MAX_SLUG_DEPTH + 1} 级（当前 ${depth + 1} 级）`;
  }
  return null;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Schemas                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * `name_i18n` map. At minimum we need a `zh` key (the primary locale);
 * additional locales are free-form `Record<string, string>`. We do NOT
 * use `z.record(z.string())` because that would accept arbitrary keys
 * — instead, the runtime layer allows any locale string but `zh` is
 * required.
 */
export const NameI18nSchema = z
  .object({
    zh: z.string().min(1).optional(),
    en: z.string().min(1).optional(),
  })
  .catchall(z.string().min(1))
  .refine((m) => m.zh != null && m.zh.length > 0, {
    message: 'name_i18n.zh is required (use `name_i18n.zh` or fall back via legacy `name`)',
  });

export const TagSchema = z.object({
  slug: z.string().regex(PATH_STYLE_SLUG_RE, 'slug must be path-style kebab-case (e.g. lib/cli)'),
  dimension: z.enum(['shape', 'modality', 'task', 'domain', 'industry']),
  name_i18n: NameI18nSchema,
  description: z.string().optional(),
})
/**
 * IF-15-01 polish 步 4 (2026-07): `.strict()` rejects unknown keys —
 * including the legacy `parent:` field. The schema is the single source
 * of truth; tag hierarchy is encoded in `slug` itself (path-style),
 * so `parent` would only ever be redundant.
 */
.strict();

/**
 * Parsed-on-disk shape (before the legacy `name` shim is filled in by the
 * loader). Optional because YAML files may not carry it; the loader
 * (`lib/taxonomy.ts:loadTaxonomy`) mirrors it from `name_i18n.zh`.
 */
export const TagOnDiskSchema = TagSchema.extend({
  /** @deprecated Use `name_i18n.zh` instead. */
  name: z.string().optional(),
});
export type TagOnDisk = z.infer<typeof TagOnDiskSchema>;

/**
 * Client-safe `Tag` shape — the schema `Tag` PLUS the optional `name`
 * legacy shim. Server-side `lib/taxonomy.ts:loadTaxonomy` populates `name`
 * from `name_i18n.zh`; client components receive `Tag[]` via props and
 * need to typecheck against it. Using `Tag` directly would fail because
 * the server data carries a `name` field the schema doesn't declare.
 * New code should prefer `name_i18n[locale]` / `displayName(tag, locale)`
 * and ignore `name`.
 */
export type ClientTag = Tag & { /** @deprecated */ name?: string };

export type Tag = z.infer<typeof TagSchema>;
export type NameI18n = z.infer<typeof NameI18nSchema>;

const DimensionSchema = z.object({
  id: z.enum(['shape', 'modality', 'task', 'domain', 'industry']),
  name: z.string().optional(), // @deprecated; use name_i18n.zh (kept for legacy YAML compat)
  name_i18n: NameI18nSchema.optional(),
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Dimension dependency rules (UC-10 / DA-16)                                */
/* ────────────────────────────────────────────────────────────────────────── */

/** The five tag dimensions, reused by the dependency-rule schema. */
export const DIMENSION_IDS = ['shape', 'modality', 'task', 'domain', 'industry'] as const;

/**
 * A single dependency rule's `when` clause — the predicate that decides
 * whether the rule applies to a given repo's tags. Matched against the slugs
 * the repo already carries in `when.dim`:
 *
 *   - `op: eq`  → the dim's slugs include `value`.
 *   - `op: in`  → the dim's slugs intersect `values`.
 */
export const DependencyWhenSchema = z
  .object({
    dim: z.enum(DIMENSION_IDS),
    op: z.enum(['in', 'eq']),
    values: z.array(z.string()).optional(),
    value: z.string().optional(),
  })
  .refine((w) => (w.op === 'in' ? Array.isArray(w.values) : typeof w.value === 'string'), {
    message: 'op:in requires `values`; op:eq requires `value`',
  });

/**
 * A dependency rule. When the `when` predicate matches, the listed dims are
 * either `hide`-d (not applicable — UI grays them out, LLM must not fill) or
 * `require`-d (expected — LLM should fill, filter treats absence as notable).
 * A rule may carry `hide`, `require`, or both.
 */
export const DependencyRuleSchema = z.object({
  when: DependencyWhenSchema,
  hide: z.array(z.enum(DIMENSION_IDS)).optional(),
  require: z.array(z.enum(DIMENSION_IDS)).optional(),
  // UC-14-06 优化升级 (2026-07-28): `enabled: false` 标记可选用规则
  enabled: z.boolean().optional(),
});

export type DependencyWhen = z.infer<typeof DependencyWhenSchema>;
export type DependencyRule = z.infer<typeof DependencyRuleSchema>;

export const TaxonomySchema = z.object({
  dimensions: z.array(DimensionSchema).min(1),
  tags: z.array(TagSchema),
  /**
   * Optional dimension-dependency rules (UC-10 / DA-16). Absent → "no rules"
   * (every dimension always applies), preserving v1 backward compatibility.
   */
  dependencies: z.array(DependencyRuleSchema).optional(),
});

export type Taxonomy = z.infer<typeof TaxonomySchema>;

/* ────────────────────────────────────────────────────────────────────────── */
/*  Display helper                                                            */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Resolve the best display name for a tag given a locale. Fallback order:
 *
 *   `name_i18n[locale]` → `name_i18n.zh` → `name_i18n.en` → slug
 *
 * The last two fallbacks exist so a UI component always has *something*
 * to render — even if the YAML is mid-migration and has only one locale
 * filled in. Pure function; safe for both server and client bundles.
 */
export function displayName(tag: Pick<Tag, 'slug' | 'name_i18n'> & Partial<Pick<Tag, 'description'>>, locale: string): string {
  const i18n = tag.name_i18n;
  if (i18n[locale] && i18n[locale]!.length > 0) return i18n[locale]!;
  if (i18n.zh && i18n.zh.length > 0) return i18n.zh;
  if (i18n.en && i18n.en.length > 0) return i18n.en;
  // Last resort: surface the slug so the user sees *something*.
  return tag.slug;
}

/**
 * IF-15-01 polish 步 2 — locale-aware display name for a dimension.
 * Mirror of `displayName()` for tags. Falls back: explicit `name` (legacy) →
 * `name_i18n[locale]` → `name_i18n.zh` → `name_i18n.en` → dimension id.
 */
export function displayDimensionName(
  dim: { id: string; name?: string; name_i18n?: { zh?: string; en?: string } & Record<string, string> },
  locale: string,
): string {
  if (dim.name_i18n) {
    const i18n = dim.name_i18n;
    if (i18n[locale] && i18n[locale]!.length > 0) return i18n[locale]!;
    if (i18n.zh && i18n.zh.length > 0) return i18n.zh;
    if (i18n.en && i18n.en.length > 0) return i18n.en;
  }
  if (dim.name && dim.name.length > 0) return dim.name;
  return dim.id;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Sort comparator — group parents with their children (UC-13-01 UX)           */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Sort two `Tag`s so that, in the resulting order, each parent is
 * immediately followed by its children. The grouping key is the
 * path-style `slug` itself — IF-15-01 步 4 made `slug` the single
 * source of truth for hierarchy, so lexicographic order on
 * path-style slugs already groups children after their parent:
 * `ocr` < `ocr/document-ai` < `ocr/scene-text` < `generation`.
 *
 * Why not just sort by `slug`?
 *   Because `generation` and `image-generation` would land next to each
 *   other alphabetically, but neither is the parent of the other.
 *   The path-style encoding solves this — the actual child slug is
 *   `generation/image-generation`, which sorts after `generation` and
 *   before any sibling under a different parent.
 *
 * Pure function. Lives in `taxonomy-schema.ts` (no `node:fs` import) so
 * client components can pull it in directly without dragging the
 * server-only taxonomy loader into their bundle.
 *
 * Used by:
 * - `<TagEditor>` candidate list (UC-13-01 — the most visible win —
 *   children no longer scatter to the bottom of their dim section).
 *
 * @example
 *   tags.sort(compareByParentPath);
 *   // [ocr, ocr/document-ai, ocr/scene-text, generation, generation/image-generation, ...]
 */
export function compareByParentPath(a: Pick<Tag, 'slug'>, b: Pick<Tag, 'slug'>): number {
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/**
 * Convenience helper: return a *copy* of `tags` sorted by
 * `compareByParentPath`. Doesn't mutate the input. Generic over `T`
 * so callers can sort narrower shapes without a wide `Tag` allocation.
 */
export function sortByParentPath<T extends Pick<Tag, 'slug'>>(
  tags: readonly T[],
): T[] {
  return [...tags].sort((a, b) =>
    compareByParentPath(a as unknown as Tag, b as unknown as Tag),
  );
}
