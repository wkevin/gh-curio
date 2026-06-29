import type { RepoSummary } from './repo-store';
import { ALL_DIMS, isDimension, type Dimension } from './tag-types';

// Re-export for callers that want one-stop shopping.
export { ALL_DIMS, isDimension };
export type { Dimension };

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
 * Selection keys are either plain slugs ("lib") or dimension-prefixed
 * ("shape/lib"). The unprefixed form defaults to no specific dimension, so
 * `lib` would match `lib` in ANY dimension. We prefer the prefixed form to
 * keep behavior explicit.
 */
export type Selection = Partial<Record<Dimension, string[]>>;

/** Parse raw query params (e.g. `?tag=shape/lib&tag=task/generation`) into a Selection. */
export function parseSelection(params: string[] | string | undefined): Selection {
  const list = Array.isArray(params) ? params : params ? [params] : [];
  const out: Selection = {};
  for (const raw of list) {
    const tag = decodeURIComponent(raw).trim();
    if (!tag) continue;
    const [maybeDim, ...rest] = tag.split('/');
    if (isDimension(maybeDim) && rest.length > 0) {
      const slug = rest.join('/');
      if (slug) (out[maybeDim] ??= []).push(slug);
    } else {
      // No dimension prefix → treat as a wildcard; push into every dim
      // the repo model has. This is forgiving for hand-typed URLs.
      for (const dim of ALL_DIMS) (out[dim] ??= []).push(tag);
    }
  }
  return out;
}

/** Serialize a Selection back to URL query params (`?tag=...&tag=...`). */
export function serializeSelection(sel: Selection): string[] {
  const out: string[] = [];
  for (const [dim, slugs] of Object.entries(sel)) {
    for (const slug of slugs ?? []) out.push(`${dim}/${slug}`);
  }
  return out;
}

/** Returns true if `repo` satisfies the Selection. */
export function matchesSelection(repo: RepoSummary, sel: Selection): boolean {
  for (const [dim, slugs] of Object.entries(sel)) {
    if (!slugs || slugs.length === 0) continue;
    const repoSlugs = repo.tags[dim as Dimension] ?? [];
    const ok = slugs.some((slug) => repoSlugs.includes(slug));
    if (!ok) return false;
  }
  return true;
}

/** Filter a list of repos by a Selection. */
export function filterRepos(repos: RepoSummary[], sel: Selection): RepoSummary[] {
  if (Object.keys(sel).length === 0) return repos;
  return repos.filter((r) => matchesSelection(r, sel));
}

/** True if the Selection is empty. */
export function isEmptySelection(sel: Selection): boolean {
  return Object.values(sel).every((arr) => !arr || arr.length === 0);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Sort                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Sortable fields. Kept narrow on purpose — adding a field means updating the
 * SortMenu UI too, so we want explicit opt-in.
 *
 *  - `fetchedAt` — when we last refreshed metadata from GitHub (default)
 *  - `createdAt` — GitHub's `created_at`, i.e. when the repo was created
 *  - `stars`      — popularity
 *  - `name`       — alphabetical by repo title
 */
export type SortBy = 'fetchedAt' | 'createdAt' | 'stars' | 'name';
export type SortOrder = 'asc' | 'desc';

/** Stable parse of `?sort=` query param. Falls back to defaults. */
export function parseSort(
  raw: string | string[] | undefined,
): { by: SortBy; order: SortOrder } {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const [byRaw, orderRaw] = (value ?? '').split(':');
  const by: SortBy =
    byRaw === 'createdAt' || byRaw === 'stars' || byRaw === 'name' ? byRaw : 'fetchedAt';
  const order: SortOrder = orderRaw === 'asc' ? 'asc' : 'desc';
  return { by, order };
}

/** Default order is `desc` for everything except `name` (which reads better asc). */
export function defaultOrderFor(by: SortBy): SortOrder {
  return by === 'name' ? 'asc' : 'desc';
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
    if (by === 'name') return r.title.toLowerCase();
    if (by === 'stars') return r.stars ?? 0;
    if (by === 'createdAt') return r.createdAt ?? '';
    return r.fetchedAt ?? '';
  };
  const emptySentinel = by === 'stars' ? -Infinity : '';
  const out = repos.slice();
  out.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const aEmpty = ka === emptySentinel;
    const bEmpty = kb === emptySentinel;
    if (aEmpty && !bEmpty) return 1;
    if (!aEmpty && bEmpty) return -1;
    if (ka < kb) return -1 * dir;
    if (ka > kb) return 1 * dir;
    return 0;
  });
  return out;
}
