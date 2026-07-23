import type { RepoSummary } from './repo-store';
import type { Taxonomy } from './taxonomy';
import { ALL_DIMS, isDimension, type Dimension } from './tag-types';

// Re-export for callers that want one-stop shopping.
export { ALL_DIMS, isDimension };
export type { Dimension };

/* ────────────────────────────────────────────────────────────────────────── */
/*  Selection model                                                            */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Per-tag mode — what "this tag is selected" actually means:
 *
 *  - `'include'`   (default on first click)  match the repo's tag OR any of
 *                                              its descendants in the taxonomy tree.
 *  - `'exclude'`                          disqualify repos that have this tag
 *                                              OR any descendant.
 *
 * Click cycles (UC-13-03): off → include → exclude → off. The old 4-state
 * cycle had a middle `'only'` (precision, no descendants) state; it was
 * dropped to lighten the click burden. For backward compatibility the `=`
 * URL prefix (and any persisted `mode: 'only'`) is MIGRATED to `include`
 * on read — the same slug is still filtered in, just with the (wider)
 * descendant-expanding semantics.
 *
 * The `'include'` and `'exclude'` modes are EXPANDED at parse time into a flat
 * list of slugs (`FilterState` below). This keeps the runtime filter logic
 * pure — it never needs to look at the taxonomy to evaluate a match.
 *
 * URL encoding (per `?tag=...` param):
 *  - `+shape/lib` (or bare `shape/lib`) → include + children
 *  - `=shape/lib`                       → legacy "only"; migrated to include
 *  - `-shape/lib`                       → exclude + descendants
 */
export type TagMode = 'include' | 'exclude';

/** Per-tag UI state — a single tag the user has clicked on. */
export interface TagEntry {
  dim: Dimension;
  slug: string;
  mode: TagMode;
}

/** Ordered list of user-selected tags. The order is the click order; the
 *  filter evaluation does not depend on order (OR within a dim, AND across). */
export type TagSelection = TagEntry[];

/**
 * Multi-dimensional tag filtering with set semantics:
 *
 *  - Within a single dimension: OR — a repo matches if it has AT LEAST ONE
 *    of the selected tags in that dimension.
 *  - Across dimensions: AND — a repo must satisfy all selected dimensions.
 *
 * Examples (selected = { shape: ['lib'], task: ['generation'] }):
 *  - { shape: ['lib'], task: ['generation', 'retrieval'] } → match
 *  - { shape: ['lib'] }                                      → NO match (no task selected)
 *  - { shape: ['app'],  task: ['generation'] }                → NO match (shape wrong)
 *  - { shape: [],       task: ['generation'] }                → NO match (shape filter empty)
 *
 * An empty `selected` filter returns all repos unchanged.
 *
 * `Selection` is the post-expansion form: `'include'` / `'exclude'` modes have
 * already been widened with their descendants from the taxonomy. The expanded
 * representation means `matchesSelection` never needs taxonomy at runtime.
 *
 * The unprefixed slug form ("lib" with no `shape/` prefix) defaults to no
 * specific dimension, so `lib` would match `lib` in ANY dimension. We keep
 * that forgiving behavior for hand-typed URLs.
 */
export type Selection = Partial<Record<Dimension, string[]>>;

/**
 * Combined include + exclude post-expansion state. Both are bag-of-slugs per
 * dim, OR within a dim.
 *
 * Match rule (for a single repo):
 *  - For every dim present in `include`, the repo must have ≥1 of those slugs.
 *  - For every dim present in `exclude`, the repo must have 0 of those slugs.
 *  - Dims absent from `include` are not constrained.
 *  - Dims absent from `exclude` are not constrained.
 *  - If both are empty, the filter is a no-op (matches all).
 */
export interface FilterState {
  include: Selection;
  exclude: Selection;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Parse / serialize                                                         */
/* ────────────────────────────────────────────────────────────────────────── */

/** Prefix character that signals the tag's mode in the URL. */
const MODE_PREFIX = {
  include: '+',
  exclude: '-',
} as const satisfies Record<TagMode, string>;

/**
 * Map URL prefix → mode. Returns `'include'` (the default) when unprefixed.
 * The legacy `=` (old "only") prefix is MIGRATED to `include` (UC-13-03) so
 * old bookmarks / saved views keep filtering the same slug in.
 */
function prefixToMode(prefix: string | undefined): TagMode {
  if (prefix === '-') return 'exclude';
  return 'include';
}

/** Encode a mode as its URL prefix. `undefined` (no prefix) is `'include'`. */
function modeToPrefix(mode: TagMode): string {
  return MODE_PREFIX[mode];
}

/**
 * Parse a single `?tag=...` value into (mode, dim, slug) parts. Returns null
 * if the value is empty or otherwise unusable after decoding.
 *
 * Recognized forms:
 *  - `+shape/lib` / `=shape/lib` / `-shape/lib`  → prefixed mode
 *  - `shape/lib`                                 → mode=include, dim=shape
 *  - `lib`                                       → mode=include, dim omitted
 *                                                (caller treats as wildcard)
 *
 * **Default mode is `include`** (M11-T5): an unprefixed tag expands to
 * itself + descendants at parse time, so selecting `foo` matches both
 * `foo` and any nested `foo/bar`. To opt out of expansion, prefix with
 * `=` for the precision (`only`) mode.
 */
function parseOneTag(raw: string): { mode: TagMode; maybeDim: string; slug: string } | null {
  let rest = raw;
  let mode: TagMode;
  if (rest.startsWith('+') || rest.startsWith('=') || rest.startsWith('-')) {
    mode = prefixToMode(rest[0]);
    rest = rest.slice(1);
  } else {
    mode = 'include';
  }
  const decoded = decodeURIComponent(rest).trim();
  if (!decoded) return null;
  const slashIdx = decoded.indexOf('/');
  if (slashIdx === -1) {
    // No separator — the whole string is the slug; dim is omitted (caller
    // treats as a wildcard across all dims).
    return { mode, maybeDim: decoded, slug: decoded };
  }
  const maybeDim = decoded.slice(0, slashIdx);
  const slug = decoded.slice(slashIdx + 1);
  if (!slug) return null; // "shape/" with no slug is not a valid tag
  return { mode, maybeDim, slug };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Taxonomy descendants                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Collect `slug` + every transitive child of `slug` in `dim` from the
 * taxonomy tree. Used to expand `'include'` and `'exclude'` modes at parse
 * time so the filter logic stays pure.
 *
 * If `slug` does not exist in `taxonomy.tags` (e.g. user-typed URL pointing
 * to a tag the user deleted), returns `[]` rather than synthesizing a single-
 * element result. That way an unknown tag is a no-op filter rather than a
 * silently-broken match-everything entry.
 *
 * Self-referential or cyclic parents are caught at taxonomy load
 * (`validateParentReferences`); we don't defend against them here.
 */
export function collectDescendants(
  taxonomy: Taxonomy,
  dim: Dimension,
  slug: string,
): string[] {
  // Verify the slug actually exists in the taxonomy for this dim. We don't
  // walk from a possibly-orphan slug.
  const exists = taxonomy.tags.some((t) => t.dimension === dim && t.slug === slug);
  if (!exists) return [];

  // IF-15-01 polish 步 4: descendants are tags whose slug starts with
  // `${slug}/`. Replace the old `tag.parent === slug` parent-map scan.
  const prefix = slug + '/';
  const childSlugs = taxonomy.tags
    .filter((t) => t.dimension === dim && t.slug.startsWith(prefix))
    .map((t) => t.slug);
  // Return [self, ...children (transitive)] — callers want the matched
  // slug included so a filter on `ocr` also matches repos tagged with
  // `ocr/scene-text`. We dedupe and walk in path order for stability.
  const out = [slug];
  const seen = new Set([slug]);
  const walk = (s: string) => {
    for (const c of childSlugs) {
      if (seen.has(c)) continue;
      if (c.startsWith(s + '/')) {
        seen.add(c);
        out.push(c);
        walk(c);
      }
    }
  };
  walk(slug);
  return out;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Parsing entry points                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

export interface ParseResult {
  /** Per-tag UI state (un-expanded, preserves click order + mode). */
  tags: TagSelection;
  /** Post-expansion filter state, ready for `matchesSelection`. */
  state: FilterState;
}

/**
 * Parse raw query params into both the per-tag UI list and the post-expansion
 * filter state. `taxonomy` is required so we can expand `'include'` /
 * `'exclude'` modes with their descendants at parse time. When `taxonomy` is
 * omitted, no expansion is performed (each `TagEntry` is added verbatim to
 * the `include` set, which is equivalent to a flat un-expanded filter) —
 * useful for tests that don't need a real taxonomy.
 *
 * The default mode for any unprefixed tag is `include`, which auto-expands
 * to self + descendants when a taxonomy is provided (M11-T5). So the
 * round-trip flow is: user clicks a tag → URL gets `+dim/foo` → next
 * request, `parseSelection` expands `foo` to `{foo, foo/bar, ...}` and
 * hands the flat set to `matchesSelection`. This keeps `matchesSelection`
 * itself pure (no taxonomy dependency) while still letting the default
 * "select parent → match subtree" behavior work.
 */
export function parseSelection(
  params: string[] | string | undefined,
  taxonomy?: Taxonomy,
): ParseResult {
  const list = Array.isArray(params) ? params : params ? [params] : [];
  const tags: TagSelection = [];
  const include: Selection = {};
  const exclude: Selection = {};

  for (const raw of list) {
    const parsed = parseOneTag(raw);
    if (!parsed) continue;
    const { mode, maybeDim, slug } = parsed;

    // Build the per-tag UI entry first. We push one entry per dim we land on
    // (so an unprefixed slug becomes one entry per dimension — the wildcard
    // behavior). For dim-prefixed slugs the entry is single.
    const targetDims: Dimension[] = isDimension(maybeDim)
      ? [maybeDim]
      : [...ALL_DIMS];

    for (const dim of targetDims) {
      tags.push({ dim, slug, mode });

      // Both include and exclude expand with descendants (the legacy
      // no-expansion `only` mode was removed in UC-13-03 and migrated to
      // include).
      const expanded =
        taxonomy != null
          ? collectDescendants(taxonomy, dim, slug)
          : [slug];
      const bag = mode === 'exclude' ? exclude : include;
      for (const s of expanded) (bag[dim] ??= []).push(s);
    }
  }

  return { tags, state: { include, exclude } };
}

/**
 * Serialize a `FilterState` back to URL query params. Mode is encoded as a
 * per-slug prefix; the default `include` mode uses `+` so the URL stays
 * self-describing (no "what does a bare `shape/lib` mean?" ambiguity for
 * readers). Bare `shape/lib` is still accepted on the way in, though.
 */
export function serializeFilterState(state: FilterState): string[] {
  const out: string[] = [];
  for (const [dim, slugs] of Object.entries(state.include)) {
    for (const slug of slugs ?? []) out.push(`+${dim}/${slug}`);
  }
  for (const [dim, slugs] of Object.entries(state.exclude)) {
    for (const slug of slugs ?? []) out.push(`-${dim}/${slug}`);
  }
  return out;
}

/**
 * Serialize a `TagSelection` (the UI's view) back to URL params. This is the
 * canonical round-trip path: what the user sees in the bar is what gets
 * pushed to the URL. Distinct from `serializeFilterState` in that:
 *
 *  - It preserves the original click order and exact mode (so a user
 *    selecting `lib` as `'exclude'` doesn't get rewritten on every keystroke).
 *  - 'exclude' is emitted as `-...`; 'include' as `+...`. (The legacy `=`
 *    "only" prefix is never emitted — UC-13-03 removed that mode.)
 */
export function serializeTagSelection(sel: TagSelection): string[] {
  return sel.map((t) => `${modeToPrefix(t.mode)}${t.dim}/${t.slug}`);
}

/** Backwards-compatible alias for the old single-arg serialize, used by
 *  callers that still pass a `Selection`. New code should prefer
 *  `serializeTagSelection` or `serializeFilterState`. */
export function serializeSelection(sel: Selection): string[] {
  return serializeFilterState({ include: sel, exclude: {} });
}

/**
 * UC-05-04 优化升级 #1 — set-equality on two `TagSelection`s.
 *
 * Unlike `serializeFilterState` / a JSON.stringify compare, the comparison
 * is **order-insensitive** (selection order is meaningless — it's click
 * order, not semantic) and treats the (dim, slug, mode) triple as the key.
 *
 * Used to decide whether a saved view still matches the URL's `?tag=` state:
 * when they differ, the view is "stale" (still in `?saved=` but the user
 * has since edited the chip selection around it).
 */
export function tagSelectionsEqual(a: TagSelection, b: TagSelection): boolean {
  if (a.length !== b.length) return false;
  const key = (t: TagEntry): string => `${t.mode}:${t.dim}:${t.slug}`;
  const aKeys = new Set(a.map(key));
  return b.every((t) => aKeys.has(key(t)));
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Matching                                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

/** Returns true if `repo` satisfies the FilterState. */
export function matchesSelection(repo: RepoSummary, state: FilterState): boolean {
  // Include: for every dim in `include`, the repo must have ≥1 of the slugs.
  for (const [dim, slugs] of Object.entries(state.include)) {
    if (!slugs || slugs.length === 0) continue;
    const repoSlugs = repo.tags[dim as Dimension] ?? [];
    const ok = slugs.some((slug) => repoSlugs.includes(slug));
    if (!ok) return false;
  }
  // Exclude: for every dim in `exclude`, the repo must have 0 of the slugs.
  for (const [dim, slugs] of Object.entries(state.exclude)) {
    if (!slugs || slugs.length === 0) continue;
    const repoSlugs = repo.tags[dim as Dimension] ?? [];
    const ok = slugs.some((slug) => repoSlugs.includes(slug));
    if (ok) return false;
  }
  return true;
}

/** Filter a list of repos by a FilterState. Empty state → return the same
 *  array (cheap reference equality, lets the table skip work). */
export function filterRepos(repos: RepoSummary[], state: FilterState): RepoSummary[] {
  if (isEmptyFilterState(state)) return repos;
  return repos.filter((r) => matchesSelection(r, state));
}

/** True if the FilterState is a no-op (both include and exclude are empty). */
export function isEmptyFilterState(state: FilterState): boolean {
  const incEmpty = Object.values(state.include).every((arr) => !arr || arr.length === 0);
  const excEmpty = Object.values(state.exclude).every((arr) => !arr || arr.length === 0);
  return incEmpty && excEmpty;
}

/** True if the FilterState has any constraint (include or exclude). */
export function hasActiveFilter(state: FilterState): boolean {
  return !isEmptyFilterState(state);
}

/** Legacy: true if the include side of a Selection is empty. Kept so existing
 *  callers (and tests) that pass a bare `Selection` still work. */
export function isEmptySelection(sel: Selection): boolean {
  return isEmptyFilterState({ include: sel, exclude: {} });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Sort                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Sortable fields. Each list column has a corresponding SortBy so the user
 * can sort by clicking the column header. Adding a column means adding a
 * field here AND a header cell in `components/repo-list-header.tsx`.
 *
 *  - `fetchedAt` — when we last refreshed metadata from GitHub (default)
 *  - `createdAt` — GitHub's `created_at`, i.e. when the repo was created
 *  - `stars`     — popularity (numeric)
 *  - `forks`     — popularity (numeric)
 *  - `size`      — repo size in KB (numeric)
 *  - `name`      — alphabetical by repo title
 *  - `language`  — primary language, alphabetical
 *  - `license`   — SPDX id, alphabetical
 */
export type SortBy =
  | 'fetchedAt'
  | 'createdAt'
  | 'stars'
  | 'forks'
  | 'size'
  | 'name'
  | 'language'
  | 'license';
export type SortOrder = 'asc' | 'desc';

const SORT_FIELDS: readonly SortBy[] = [
  'fetchedAt',
  'createdAt',
  'stars',
  'forks',
  'size',
  'name',
  'language',
  'license',
] as const;

const TEXT_FIELDS: readonly SortBy[] = ['name', 'language', 'license'] as const;
const NUMERIC_FIELDS: readonly SortBy[] = ['stars', 'forks', 'size'] as const;

/** Stable parse of `?sort=` query param. Falls back to defaults. */
export function parseSort(
  raw: string | string[] | undefined,
): { by: SortBy; order: SortOrder } {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const [byRaw, orderRaw] = (value ?? '').split(':');
  const by: SortBy = (SORT_FIELDS as readonly string[]).includes(byRaw)
    ? (byRaw as SortBy)
    : 'stars';
  const order: SortOrder = orderRaw === 'asc' ? 'asc' : 'desc';
  return { by, order };
}

/**
 * UC-17-01 — orthogonal collection filter.
 *
 * `?collection=<id>` is a separate URL dimension from `?saved=<id>`
 * (tag collection): it intersects the post-`filterRepos` result with the
 * user-curated `repoSlugs[]` of that collection. Empty / null collection
 * id means "no collection filter" — return the input unchanged.
 *
 * Pure helper, no IO. The caller (list page) is responsible for resolving
 * `id → repoSlugs[]` (typically via IF-20-01 `useLocalCollections()` on
 * the client side, mirroring the admin server collection store when present).
 */
export function filterByCollection(
  repos: import('./repo-store').RepoSummary[],
  collectionRepoSlugs: string[] | null | undefined,
): import('./repo-store').RepoSummary[] {
  if (!collectionRepoSlugs || collectionRepoSlugs.length === 0) return repos;
  const set = new Set(collectionRepoSlugs);
  return repos.filter((r) => set.has(r.slug));
}

/** Default order: `desc` for numeric/date fields, `asc` for text fields. */
export function defaultOrderFor(by: SortBy): SortOrder {
  return (TEXT_FIELDS as readonly SortBy[]).includes(by) ? 'asc' : 'desc';
}

/**
 * Sort a list of repos by the given field. Returns a new array. Empty /
 * missing values sort last regardless of order — we'd rather a corrupt MD
 * show up at the bottom than pretend `"" < "2013-05-24"`.
 */
export function sortRepos(
  repos: import('./repo-store').RepoSummary[],
  by: SortBy,
  order: SortOrder,
): import('./repo-store').RepoSummary[] {
  const dir = order === 'asc' ? 1 : -1;
  const key = (r: import('./repo-store').RepoSummary): string | number => {
    switch (by) {
      case 'name':
        return r.title.toLowerCase();
      case 'stars':
        return r.stars ?? 0;
      case 'forks':
        return r.forks ?? 0;
      case 'size':
        return r.sizeKB ?? 0;
      case 'createdAt':
        return r.createdAt ?? '';
      case 'language':
        return (r.language ?? '').toLowerCase();
      case 'license':
        return (r.license ?? '').toLowerCase();
      case 'fetchedAt':
      default:
        return r.fetchedAt ?? '';
    }
  };
  const isNumeric = (NUMERIC_FIELDS as readonly SortBy[]).includes(by);
  const emptySentinel = isNumeric ? -Infinity : '';
  const out = repos.slice();
  out.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const aEmpty = ka === emptySentinel || (typeof ka === 'string' && ka === '');
    const bEmpty = kb === emptySentinel || (typeof kb === 'string' && kb === '');
    if (aEmpty && !bEmpty) return 1;
    if (!aEmpty && bEmpty) return -1;
    if (ka < kb) return -1 * dir;
    if (ka > kb) return 1 * dir;
    return 0;
  });
  return out;
}
