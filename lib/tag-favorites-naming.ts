import { ALL_DIMS, type Dimension } from './tag-types';
import type { ClientTag } from './taxonomy-schema';

/**
 * Auto-name generator for the `<TagFavoritesBar>` chip strip.
 *
 * When the user clicks `+ 收藏当前筛选`, the new favorite gets a
 * pre-filled name derived from the currently-selected tags — so the
 * common case ("I picked these tags, save them") is one Enter away
 * from a named favorite.
 *
 * Algorithm:
 *
 *   1. Group the selected tags by `dim` (bucket order = `ALL_DIMS`).
 *   2. Within each bucket, sort slugs ascending (stable, locale-blind
 *      so the same selection always generates the same name).
 *   3. For each slug, resolve a display label via
 *      `name_i18n[locale] ?? name_i18n.zh ?? slug`.
 *   4. Join labels inside a bucket with `&`, buckets with `|`.
 *   5. Skip empty buckets entirely so leading/trailing/interior `|`
 *      separators are never produced.
 *   6. Cap the result at 64 characters (matches the schema's
 *      `name.max(64)`). If the natural name is longer, truncate at
 *      the previous `|` or `&` boundary and append `…` (a single
 *      U+2026 HORIZONTAL ELLIPSIS, not `...`).
 *
 * The function is pure — no React / no DOM. Lives in `lib/` so both
 * the chip strip and any future command-palette / CLI surface can
 * reuse it without dragging client-only deps in.
 */

export type SelectedTagForNaming = {
  dim: Dimension;
  slug: string;
  mode: 'include' | 'exclude';
};

/**
 * Minimal tag shape the auto-name generator needs. Reuses the canonical
 * `ClientTag` `name_i18n` map so callers can pass the full taxonomy
 * array from `loadTaxonomy()` without re-typing.
 */
export type TaxonomyTagForNaming = Pick<
  ClientTag,
  'dimension' | 'slug' | 'name_i18n'
>;

export type SupportedLocale = 'zh' | 'en';

/** Hard cap matching `TagFavoriteSchema.name.max(64)`. */
const NAME_MAX = 64;
/** Ellipsis used when the natural name overflows `NAME_MAX`. */
const ELLIPSIS = '…';

/**
 * Build the auto-name for the currently-selected tags.
 *
 * Returns `''` when `selectedTags` is empty (the caller is expected to
 * fall back to a localized default like "我的收藏" / "My favorite" in
 * that case).
 */
export function generateFavoriteName(
  selectedTags: readonly SelectedTagForNaming[],
  taxonomy: readonly TaxonomyTagForNaming[],
  locale: SupportedLocale,
): string {
  if (selectedTags.length === 0) return '';

  // Index taxonomy by `${dimension}:${slug}` for O(1) lookups.
  const byKey = new Map<string, TaxonomyTagForNaming>();
  for (const t of taxonomy) {
    byKey.set(`${t.dimension}:${t.slug}`, t);
  }

  // Bucket by dim in `ALL_DIMS` order so the generated name has a
  // stable shape across selections.
  const buckets: Map<Dimension, string[]> = new Map();
  for (const tag of selectedTags) {
    if (!ALL_DIMS.includes(tag.dim)) continue; // unknown dim → skip
    const label = resolveLabel(tag, byKey, locale);
    const list = buckets.get(tag.dim);
    if (list) {
      list.push(label);
    } else {
      buckets.set(tag.dim, [label]);
    }
  }

  if (buckets.size === 0) return '';

  // Emit buckets in `ALL_DIMS` order; sort labels inside each bucket.
  const segments: string[] = [];
  for (const dim of ALL_DIMS) {
    const labels = buckets.get(dim);
    if (!labels || labels.length === 0) continue;
    labels.sort(); // ascending; deterministic for stable input
    segments.push(labels.join('&'));
  }

  const joined = segments.join('|');
  return capLength(joined);
}

/**
 * Resolve a single (dim, slug) into a display label. The lookup chain
 * matches the rest of the app: locale-specific first, then zh, then
 * the raw slug as a last resort.
 */
function resolveLabel(
  tag: SelectedTagForNaming,
  byKey: Map<string, TaxonomyTagForNaming>,
  locale: SupportedLocale,
): string {
  const entry = byKey.get(`${tag.dim}:${tag.slug}`);
  if (!entry) return tag.slug; // unknown slug → fall back to raw
  const i18n = entry.name_i18n ?? {};
  return i18n[locale] ?? i18n.zh ?? tag.slug;
}

/**
 * Cap a name at `NAME_MAX` characters. Prefer to break at a `|` or
 * `&` boundary so the truncation looks intentional rather than
 * mid-token. If no such boundary exists within the budget, hard-truncate
 * and append `…`.
 */
function capLength(name: string): string {
  if (name.length <= NAME_MAX) return name;
  const budget = NAME_MAX - ELLIPSIS.length; // 63
  // Look for the last `|` or `&` at or before position `budget`.
  for (let i = budget; i >= 1; i--) {
    const ch = name[i];
    if (ch === '|' || ch === '&') {
      return name.slice(0, i) + ELLIPSIS;
    }
  }
  // No boundary — hard-truncate at budget.
  return name.slice(0, budget) + ELLIPSIS;
}
