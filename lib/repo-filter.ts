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
 * Multi-dimensional tag filtering with set semantics (per-dim operator
 * configurable; defaults to OR within a dim, see `DimOperator`):
 *
 *  - Within a single dimension: the operator declares whether ANY or ALL
 *    selected tags must hit (defaults to OR for backward compatibility).
 *  - Across dimensions: AND — a repo must satisfy all selected dimensions.
 *
 * Examples (selected = { shape: ['lib'], task: ['generation'] }, op = OR):
 *  - { shape: ['lib'], task: ['generation', 'retrieval'] } → match
 *  - { shape: ['lib'] }                                      → NO match (no task selected)
 *  - { shape: ['app'],  task: ['generation'] }                → NO match (shape wrong)
 *  - { shape: [],       task: ['generation'] }                → NO match (shape filter empty)
 *
 * Same `selected` with op=AND on `task` ('must have BOTH' semantics):
 *  - { shape: ['lib'], task: ['generation', 'retrieval'] } → match (both hit)
 *  - { shape: ['lib'], task: ['generation'] }              → NO match (only one of the two)
 *  - { shape: ['lib'], task: ['retrieval'] }               → NO match (only one of the two)
 *
 * An empty `selected` filter returns all repos unchanged. With 0 / 1 selected
 * slug per dim, OR and AND collapse to the same predicate so the operator
 * choice is recorded but has no observable effect on the match.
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
 * Per-dimension include-side operator (UC-20-01 / IF-23-01). `OR` (default)
 * keeps the legacy "任一命中" behavior; `AND` requires the repo to have EVERY
 * selected include tag in that dim. Excludes are NOT affected: their semantic
 * stays "任一命中即排除" so flipping the operator doesn't widen / narrow the
 * exclusion set.
 */
export type DimOperator = 'OR' | 'AND';

/** Per-dim operator map. Missing dim → OR (the default). */
export type Operators = Partial<Record<Dimension, DimOperator>>;

/**
 * Combined include + exclude post-expansion state. include / exclude are
 * bag-of-slugs per dim; the (per-dim) operator controls whether ANY or ALL
 * selected include slugs must hit within that dim.
 *
 * `operators` is OPTIONAL on the type so hand-crafted `FilterState` literals
 * (and old persisted view states) don't need to fill the field — the runtime
 * treats a missing `operators` as "all OR". `parseSelection` always
 * populates it.
 *
 * Match rule (for a single repo):
 *  - For every dim present in `include`, the repo must satisfy that dim's
 *    operator (OR: ≥1 hit / AND: every selected slug hits).
 *  - For every dim present in `exclude`, the repo must have 0 of those slugs
 *    (operator irrelevant — exclude is always 任一命中即排除).
 *  - Dims absent from `include` are not constrained.
 *  - Dims absent from `exclude` are not constrained.
 *  - If both are empty, the filter is a no-op (matches all).
 */
export interface FilterState {
  include: Selection;
  exclude: Selection;
  operators?: Operators;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Parse / serialize                                                         */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Default operator per dim — `OR` everywhere. Exposed for callers that want to
 * build a fully populated `Operators` map from a sparse one without losing
 * the "missing ⇒ OR" semantics.
 */
export const DEFAULT_DIM_OPERATOR: DimOperator = 'OR';

/** Build an `Operators` map from a sparse input by filling missing dims with OR. */
export function defaultOperators(input: Operators | undefined): Operators {
  if (!input) return {};
  const out: Operators = {};
  for (const dim of ALL_DIMS) {
    const v = input[dim];
    if (v === 'AND') out[dim] = 'AND';
    else out[dim] = 'OR';
  }
  return out;
}

/** Prefix character that signals the tag's mode in the URL. */
/**
 * URL mode prefix map — UC-02-01 + IF-23-01 polish (2026-08-05 flesh v2).
 *
 * `+` is RFC 3986 sub-delim but `URLSearchParams.toString()` encodes it as
 * `%2B` (it is also the `application/x-www-form-urlencoded` space escape),
 * which makes v1 `+shape:lib` URLs always-roundtrip as `%2Bshape%3Alib`.
 * v2 wire format side-steps that entirely:
 *
 *   - `include` → no prefix    (RFC 3986 unreserved, no encoding)
 *   - `exclude` → `~` prefix    (RFC 3986 unreserved, no encoding)
 *
 * Old `+` / `=` / `-` prefixes are still recognised on read (`prefixToMode`
 * + `parseOneTag`) for backwards compatibility with bookmarks minted during
 * the 2026-07-28 era.
 */
const MODE_PREFIX = {
  include: '',
  exclude: '~',
} as const satisfies Record<TagMode, string>;

/**
 * Map URL prefix → mode. Returns `'include'` (the default) when unprefixed.
 *
 * UC-02-01 + IF-23-01 polish (2026-08-05 flesh v2): the new wire format
 * uses `~` for exclude and no prefix for include; the v1 prefixes
 * (`+` / `=` / `-`) are still recognised here so legacy bookmarks
 * keep filtering the same slugs in.
 */
function prefixToMode(prefix: string | undefined): TagMode {
  if (prefix === '-' || prefix === '~') return 'exclude';
  // `+` and `=` (the old "only" alias) both map to include.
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
 *  - `+shape:lib` / `=shape:lib` / `-shape:lib`  → prefixed mode
 *  - `+shape/lib` / `=shape/lib` / `-shape/lib`  → prefixed mode (legacy)
 *  - `shape:lib`                                 → mode=include, dim=shape
 *  - `shape/lib`                                 → mode=include, dim=shape (legacy)
 *  - `lib`                                       → mode=include, dim omitted
 *                                                (caller treats as wildcard)
 *
 * UC-02-01 优化升级 (2026-07-28): 默认分隔符从 `/` 改成 `:`(RFC 3986
 * sub-delim,浏览器不编码);旧 wire format `+shape/s-ai/02-skill` 仍
 * 兼容(parse 同时识别 `:` 与 `/`);serializeFilterState 只写 `:`。
 *
 * **Default mode is `include`** (M11-T5): an unprefixed tag expands to
 * itself + descendants at parse time, so selecting `foo` matches both
 * `foo` and any nested `foo/bar`. To opt out of expansion, prefix with
 * `=` for the precision (`only`) mode.
 */
function parseOneTag(raw: string): { mode: TagMode; maybeDim: string; slug: string } | null {
  let rest = raw;
  let mode: TagMode;
  // UC-02-01 + IF-23-01 polish (2026-08-05 flesh v2): accept the v2 `~`
  // exclude prefix alongside legacy `+` / `=` / `-`; otherwise include is
  // unprefixed (no character to strip).
  if (rest.startsWith('~') || rest.startsWith('+') || rest.startsWith('=') || rest.startsWith('-')) {
    mode = prefixToMode(rest[0]);
    rest = rest.slice(1);
  } else {
    mode = 'include';
  }
  const decoded = decodeURIComponent(rest).trim();
  if (!decoded) return null;
  // UC-02-01 优化升级: 优先 `:` 分隔符,回退 `/` 以兼容旧 URL
  const colonIdx = decoded.indexOf(':');
  const slashIdx = decoded.indexOf('/');
  let sepIdx: number;
  if (colonIdx === -1) {
    sepIdx = slashIdx;
  } else if (slashIdx === -1) {
    sepIdx = colonIdx;
  } else {
    sepIdx = Math.min(colonIdx, slashIdx);
  }
  if (sepIdx === -1) {
    // No separator — the whole string is the slug; dim is omitted (caller
    // treats as a wildcard across all dims).
    return { mode, maybeDim: decoded, slug: decoded };
  }
  const maybeDim = decoded.slice(0, sepIdx);
  const slug = decoded.slice(sepIdx + 1);
  if (!slug) return null; // "shape:" or "shape/" with no slug is not a valid tag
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
 * Options for `parseSelection` — extended across the codebase as `FilterState`
 * accretes new fields. Currently only `operators` is read; new fields are
 * added backward-compatibly (missing keys keep their OR / default behavior).
 */
export interface ParseSelectionOptions {
  /**
   * Per-dim include operator map. `undefined` for any dim → OR
   * (the historic default). Caller typically gets this from
   * `parseOperatorParam(searchParams.get('op'))` on the page side.
   */
  operators?: Operators;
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
 *
 * Per-dim operator (UC-20-01): call-side flows pass `opts.operators`
 * (typically derived from a sibling `?op=` query param). Missing/empty
 * `opts.operators` → all OR (the historical default).
 */
export function parseSelection(
  params: string[] | string | undefined,
  taxonomy?: Taxonomy,
  opts: ParseSelectionOptions = {},
): ParseResult {
  const list = Array.isArray(params) ? params : params ? [params] : [];
  const tags: TagSelection = [];
  const include: Selection = {};
  const exclude: Selection = {};
  // `state.operators` is sparse on purpose — only dims the caller marked
  // (typically via `parseOperatorParam('?op=...')`) are recorded. Missing
  // dims are treated as OR by the matcher / serializer, so a sparse map
  // round-trips byte-identical to a fully populated one.
  const operators: Operators = opts.operators ? { ...opts.operators } : {};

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
      // 2026-07-25 fix — DO NOT flatten children into the include bag.
      // Earlier rounds pre-flattened `+shape/ai` → `[ai, ai/01-agent, ai/02-skill, ...]`
      // and then asked AND against the whole bag, which required a single repo
      // to carry every ai child to match — impossible. Storing the raw user
      // selection (+shape/ai) keeps AND semantically meaningful ("selected
      // parent OR any of its leaves satisfies the entry"); `matchesSelection`
      // does the descendant-aware match via `slugMatchesRepo`. The taxonomy
      // is intentionally not consumed here — it's only consulted at match time.
      const bag = mode === 'exclude' ? exclude : include;
      const list = (bag[dim] ??= []);
      if (!list.includes(slug)) list.push(slug);
    }
  }

  return { tags, state: { include, exclude, operators } };
}

/**
 * Serialize a `FilterState` back to URL query params. Mode is encoded as a
 * per-slug prefix; the default `include` mode uses `+` so the URL stays
 * self-describing (no "what does a bare `shape:lib` mean?" ambiguity for
 * readers). Bare `shape:lib` is still accepted on the way in, though.
 *
 * UC-02-01 优化升级 (2026-07-28): dim/slug 分隔符从 `/` 改成 `:`
 * (浏览器不编码),serialize 端只写 `:`;parse 端同时识别 `:` 与 `/`。
 *
 * Returns a structured pair so callers can serialize `?tag=` separately from
 * `?op=...` (URL convention: split them into two distinct query params so a
 * round-trip preserves the per-dim operator without polluting the tag list).
 */
export function serializeFilterState(state: FilterState): {
  tags: string[];
  operators: Operators;
} {
  const tags: string[] = [];
  // UC-02-01 + IF-23-01 polish (2026-08-05 flesh v2): use the centralized
  // `modeToPrefix` so the wire format stays in one place. v2 emits no
  // prefix for include (`dim:slug`) and `~` for exclude (`~dim:slug`).
  // Old bookmarks that came in as `+dim:slug` / `-dim:slug` still parse
  // correctly via `prefixToMode`.
  for (const [dim, slugs] of Object.entries(state.include)) {
    for (const slug of slugs ?? []) tags.push(`${modeToPrefix('include')}${dim}:${slug}`);
  }
  for (const [dim, slugs] of Object.entries(state.exclude)) {
    for (const slug of slugs ?? []) tags.push(`${modeToPrefix('exclude')}${dim}:${slug}`);
  }
  // Only emit a non-default operator (AND) — `OR` is the default and
  // its presence in the URL would just add noise to round-trip. Missing
  // `state.operators` is treated as all-OR for backward compatibility with
  // hand-crafted `FilterState` literals.
  const operators: Operators = {};
  if (state.operators) {
    for (const [dim, op] of Object.entries(state.operators)) {
      if (op === 'AND') operators[dim as Dimension] = 'AND';
    }
  }
  return { tags, operators };
}

/** Backward-compatible flat array form. Some callers want the bare tag
 *  params only (e.g. when re-pushing them onto a tag chip cycle). */
export function serializeFilterTags(state: FilterState): string[] {
  return serializeFilterState(state).tags;
}

/**
 * Encode an `Operators` map to a single `?op=...` query string of the shape
 * `shape:AND,task:AND`. Empty / all-OR input → `null` so the URL omits the
 * param entirely (URls from before the feature stay byte-identical).
 */
export function serializeOperatorParam(operators: Operators): string | null {
  const parts: string[] = [];
  for (const dim of ALL_DIMS) {
    if (operators[dim] === 'AND') parts.push(`${dim}:AND`);
  }
  return parts.length === 0 ? null : parts.join(',');
}

/**
 * Decode a `?op=...` query value into an `Operators` map. The form is
 * `shape:AND,task:AND` (CSV); unknown dims / operators are silently dropped
 * so a hand-typed typo can't corrupt the filter state.
 *
 * When Next.js hands us an array (e.g. `?op=shape:AND&op=task:AND`), we
 * treat it as if the entries were joined with `,` — so both the bracket
 * and the CSV form yield the same `Operators`.
 */
export function parseOperatorParam(
  raw: string | string[] | undefined,
): Operators {
  const joined = Array.isArray(raw) ? raw.join(',') : raw;
  if (!joined) return {};
  const out: Operators = {};
  for (const part of joined.split(',')) {
    const seg = part.trim();
    if (!seg) continue;
    const colonIdx = seg.indexOf(':');
    if (colonIdx === -1) continue;
    const dim = seg.slice(0, colonIdx);
    const op = seg.slice(colonIdx + 1);
    if (!isDimension(dim)) continue;
    if (op !== 'OR' && op !== 'AND') continue;
    out[dim] = op;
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
  // UC-02-01 优化升级 (2026-07-28): 用 `:` 作 dim/slug 分隔符
  return sel.map((t) => `${modeToPrefix(t.mode)}${t.dim}:${t.slug}`);
}

/** Backwards-compatible alias for the old single-arg serialize, used by
 *  callers that still pass a `Selection`. New code should prefer
 *  `serializeTagSelection` or `serializeFilterState`. */
export function serializeSelection(sel: Selection): string[] {
  return serializeFilterTags({ include: sel, exclude: {}, operators: {} });
}

/**
 * UC-05-04 优化升级 #1 — set-equality on two `TagSelection`s.
 *
 * Unlike `serializeFilterState` / a JSON.stringify compare, the comparison
 * is **order-insensitive** (selection order is meaningless — it's click
 * order, not semantic) and treats the (dim, slug, mode) triple as the key.
 *
 * Used to decide whether a tag preset still matches the URL's `?tag=` state:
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

/**
 * Does the `filterSlug` selection match any tag in `repoSlugs`?
 *
 * The bag-of-slugs we keep on `state.include[dim]` is a flat list of
 * ancestor-and-leaf entries collected at parse time (e.g. picking `ai`
 * yields `[ai, ai/01-agent, ai/02-skill, ...]`). When the AND per-dim
 * operator is on, comparing that flat bag against a leaf-only repo
 * (one that has `ai/02-skill` but NOT `ai` directly) would never
 * match — `repoSlugs.includes('ai')` fails — so the entire AND
 * short-circuits. To preserve the user's intent ("this dim picks
 * `ai`") we treat parent and leaf as equivalent: a filter slug X
 * matches if `repoSlugs` contains X OR any tag whose slug starts with
 * `X/`. The same applies to OR (consistent semantics across both
 * branches; OR cases were already passing because the leaf was in
 * the flat bag, but the helper makes the algorithm uniform).
 */
function slugMatchesRepo(filterSlug: string, repoSlugs: string[]): boolean {
  if (repoSlugs.includes(filterSlug)) return true;
  const prefix = `${filterSlug}/`;
  return repoSlugs.some((t) => t.startsWith(prefix));
}

/** Returns true if `repo` satisfies the FilterState. */
export function matchesSelection(repo: RepoSummary, state: FilterState): boolean {
  // Operators is optional on the FilterState literal — missing → all OR
  // (UC-20-01 backward compat for hand-crafted states / round-trips of older
  // persisted presets). The `parseSelection` path always populates it.
  const operators = state.operators ?? {};
  // Include: for every dim in `include`, the repo must satisfy that dim's
  // operator (default OR: any hit; AND: every selected slug hits via
  // `slugMatchesRepo` — which honors the parent-vs-leaf distinction so an
  // AND-filtered repo "with at least one ai/*" still matches even though
  // we flattened the parent slug itself into the include bag).
  for (const [dimKey, slugs] of Object.entries(state.include)) {
    if (!slugs || slugs.length === 0) continue;
    const dim = dimKey as Dimension;
    const repoSlugs = repo.tags[dim] ?? [];
    const op = operators[dim] === 'AND' && slugs.length > 1 ? 'AND' : 'OR';
    const ok =
      op === 'AND'
        ? slugs.every((slug) => slugMatchesRepo(slug, repoSlugs))
        : slugs.some((slug) => slugMatchesRepo(slug, repoSlugs));
    if (!ok) return false;
  }
  // Exclude: for every dim in `exclude`, the repo must have 0 of the slugs.
  // Operator does NOT apply to exclude (任一命中即排除 is the spec for UC-20-01).
  for (const [dim, slugs] of Object.entries(state.exclude)) {
    if (!slugs || slugs.length === 0) continue;
    const repoSlugs = repo.tags[dim as Dimension] ?? [];
    const ok = slugs.some((slug) => slugMatchesRepo(slug, repoSlugs));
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

/** True if the FilterState has a non-default operator on any dim (UC-20-01).
 *  Used by the sidebar to highlight "this view uses AND here" so the user
 *  knows the match rule has been tightened. */
export function hasOperatorConstraints(state: FilterState): boolean {
  if (!state.operators) return false;
  for (const dim of ALL_DIMS) if (state.operators[dim] === 'AND') return true;
  return false;
}

/**
 * UC-20-01 / IF-23-01 — order-insensitive (dim-keyed) set-equality for two
 * `Operators` maps. Mirrors `tagSelectionsEqual`'s style so `isActiveViewStale`
 * can call both with the same vocabulary. Two maps are equal if every dim
 * has the same operator; missing keys are OR (the default), so two missing
 * maps are equal and a sparse `{}` matches a fully populated all-OR map.
 */
export function operatorsEqual(a: Operators, b: Operators): boolean {
  for (const dim of ALL_DIMS) {
    const aOp = a?.[dim] ?? 'OR';
    const bOp = b?.[dim] ?? 'OR';
    if (aOp !== bOp) return false;
  }
  return true;
}

/** True if the FilterState has any constraint (include or exclude). */
export function hasActiveFilter(state: FilterState): boolean {
  return !isEmptyFilterState(state);
}

/** Legacy: true if the include side of a Selection is empty. Kept so existing
 *  callers (and tests) that pass a bare `Selection` still work. */
export function isEmptySelection(sel: Selection): boolean {
  return isEmptyFilterState({ include: sel, exclude: {}, operators: {} });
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
 * `id → repoSlugs[]` (typically via IF-20-01 `useLocalTagPresets()` on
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
