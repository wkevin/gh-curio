/**
 * Full-text search for the repos list.
 *
 * This module is deliberately framework-agnostic: it depends on MiniSearch
 * but not on React, so the same code is used by the page-server load and
 * by the unit test in `lib/__tests__/search.test.ts`.
 *
 * Design:
 * - We index a tiny `RepoSearchDoc` shape (`slug` + 3 string fields) so the
 *   payload shipped to the browser stays small. `body` is included because
 *   the note editor is a first-class user input — the spec is
 *   "title / description / note 全文搜索".
 * - Title is weighted higher than description, which is weighted higher
 *   than body, because matching a title is almost always a stronger
 *   signal than matching a sentence in the note.
 * - Prefix search is on by default so the user gets live feedback as they
 *   type ("neu" → matches "neumorphism").
 * - Fuzzy search is conservative (`0.2`) — enough to forgive a typo but
 *   not so much that every query returns every doc.
 * - Highlighting: the matched query terms are returned alongside each
 *   result, and `lib/highlight.tsx` does a substring highlight in
 *   title/description in the UI.
 *
 * Edge cases:
 * - Empty / whitespace-only query → no filtering (returns `null` from
 *   `searchRepos`, which the caller treats as "show everything").
 * - No docs → empty result.
 * - No matches → empty result.
 */

import MiniSearch from 'minisearch';
import type { RepoSearchDoc } from './repo-store';

/** Fields indexed by MiniSearch, in declaration order. Field order does
 *  not affect scoring — `boost` does — but it controls the field-id
 *  assignment inside MiniSearch's internals, so keep it stable. */
export const SEARCH_FIELDS = ['title', 'description', 'body'] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];

/** Per-field boost applied at search time. Title is the most reliable
 *  signal, so it dominates. `body` (the markdown note) is the longest
 *  text per doc, so without a lower boost it would drown the others. */
export const FIELD_BOOSTS: Record<SearchField, number> = {
  title: 4,
  description: 2,
  body: 1,
};

/** Default MiniSearch options. Exported so the test file can construct
 *  a parallel index without duplicating literals. */
export const SEARCH_OPTIONS = {
  fields: [...SEARCH_FIELDS] as string[],
  // We don't use the default idField (`id`); the doc shape uses `slug`.
  idField: 'slug',
  // Prefix + a small amount of fuzzy makes "as you type" feel responsive
  // without flooding the result list with near-misses.
  searchOptions: {
    prefix: true,
    fuzzy: 0.2,
    boost: FIELD_BOOSTS,
    combineWith: 'AND' as const,
  },
};

/** Result of a search: a slug plus the query terms that matched. The
 *  matched terms are useful for the highlight pass on the client. */
export interface SearchHit {
  slug: string;
  /** Query-side terms that hit the index (after MiniSearch's stemming /
   *  prefix expansion). Always lowercase. */
  queryTerms: string[];
}

/** Build a MiniSearch index over the given docs. Pure: no side effects,
 *  no I/O. */
export function buildSearchIndex(docs: readonly RepoSearchDoc[]): MiniSearch<RepoSearchDoc> {
  const mini = new MiniSearch<RepoSearchDoc>(SEARCH_OPTIONS);
  if (docs.length > 0) mini.addAll([...docs]);
  return mini;
}

/** Run a search and return the matching slugs + matched query terms.
 *  Returns `null` when the query is empty / whitespace — the caller
 *  treats `null` as "skip filtering" so an empty box doesn't drop
 *  every row. */
export function searchRepos(
  mini: MiniSearch<RepoSearchDoc>,
  query: string,
): SearchHit[] | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const results = mini.search(trimmed);
  return results.map((r) => ({
    slug: String(r.id),
    queryTerms: r.terms.map((t) => t.toLowerCase()),
  }));
}

/** Filter a list of repos down to those whose slug is in the search hit
 *  set. Preserves the input order so server-side sort/filter order is
 *  respected. Returns `repos` unchanged when `hits` is `null`
 *  (empty query). */
export function filterReposByHits<T extends { slug: string }>(
  repos: readonly T[],
  hits: SearchHit[] | null,
): T[] {
  if (hits == null) return [...repos];
  if (hits.length === 0) return [];
  const allow = new Set(hits.map((h) => h.slug));
  return repos.filter((r) => allow.has(r.slug));
}

/** Build a `slug → matched query terms` map for the highlight pass.
 *  Returns an empty map when `hits` is null. */
export function hitTermsBySlug(hits: SearchHit[] | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (hits == null) return out;
  for (const h of hits) {
    // Last write wins — if the same slug appears in two hits (it can with
    // multi-term queries) we keep the longer term list to maximize the
    // visual signal.
    const prev = out.get(h.slug) ?? [];
    if (h.queryTerms.length > prev.length) out.set(h.slug, h.queryTerms);
  }
  return out;
}
