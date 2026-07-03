'use client';

import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { RepoCard } from './repo-card';
import { RepoListTable } from './repo-list-table';
import type { RepoSummary, RepoSearchDoc } from '@/lib/repo-store';
import { sortRepos, type SortBy, type SortOrder } from '@/lib/repo-filter';
import {
  buildSearchIndex,
  filterReposByHits,
  hitTermsBySlug,
  searchRepos,
} from '@/lib/search';

interface RepoExplorerProps {
  /** Repos already filtered by tags server-side. We intersect the search
   *  result set with this list client-side. */
  repos: RepoSummary[];
  /** Full set of search docs (title / description / body for every repo).
   *  Used to build the index; the displayed list still pulls title /
   *  description from `repos` so the UI text stays in sync with the
   *  server-rendered values. */
  searchDocs: RepoSearchDoc[];
  view: 'card' | 'list';
  sortBy: SortBy;
  sortOrder: SortOrder;
}

/**
 * Client wrapper that owns the full-text search input and filters the
 * displayed list (card grid OR virtualized table) in real time.
 *
 * The list view used to ship its own substring filter (name / language
 * / license) inside `components/repo-list-table.tsx`; the card view had
 * no search at all. This component consolidates both: a single input at
 * the top of the results area drives a MiniSearch index over title /
 * description / body. The tag filter (sidebar) still runs server-side
 * and is intersected with the search result on the client.
 */
export function RepoExplorer({
  repos,
  searchDocs,
  view,
  sortBy,
  sortOrder,
}: RepoExplorerProps) {
  const [query, setQuery] = useState('');

  // Build the index once per `searchDocs` reference. The server hands
  // us a fresh array on every page load, so this is effectively once
  // per navigation. Re-indexing 5k docs takes <100ms on commodity
  // hardware, which is fine for an interactive page.
  const index = useMemo(() => buildSearchIndex(searchDocs), [searchDocs]);

  const hits = useMemo(() => searchRepos(index, query), [index, query]);
  const termsBySlug = useMemo(() => hitTermsBySlug(hits), [hits]);

  // Search intersect tag-filter. `repos` is already tag-filtered
  // server-side, so we just need to drop the slugs that didn't match.
  const visible = useMemo(() => {
    const filtered = filterReposByHits(repos, hits);
    return sortRepos(filtered, sortBy, sortOrder);
  }, [repos, hits, sortBy, sortOrder]);

  return (
    <div>
      <SearchBar
        query={query}
        onChange={setQuery}
        visibleCount={visible.length}
        totalCount={repos.length}
      />

      {visible.length === 0 ? (
        <NoSearchHits hasQuery={query.trim().length > 0} />
      ) : view === 'list' ? (
        <RepoListTable
          repos={visible}
          sortBy={sortBy}
          sortOrder={sortOrder}
          highlightTermsBySlug={termsBySlug}
        />
      ) : (
        <CardGrid repos={visible} highlightTermsBySlug={termsBySlug} />
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Sub-components                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

function SearchBar({
  query,
  onChange,
  visibleCount,
  totalCount,
}: {
  query: string;
  onChange: (v: string) => void;
  visibleCount: number;
  totalCount: number;
}) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <div className="relative flex-1">
        <Search
          className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="text"
          value={query}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Search title, description, notes…"
          aria-label="Full-text search across title, description, and notes"
          className="w-full rounded-md border border-input bg-background py-1.5 pl-7 pr-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
        />
      </div>
      {query && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs hover:bg-accent"
          aria-label="Clear search"
        >
          <X className="h-3 w-3" />
          Clear
        </button>
      )}
      <span
        className="text-xs text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        {query.trim()
          ? `${visibleCount} of ${totalCount}`
          : `${totalCount} ${totalCount === 1 ? 'repo' : 'repos'}`}
      </span>
    </div>
  );
}

function NoSearchHits({ hasQuery }: { hasQuery: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-12 text-center">
      <h2 className="text-lg font-semibold">No matches</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {hasQuery
          ? 'No repos match the current search. Try a different keyword or clear the search box.'
          : 'No repos match the current tag filter. Try removing some filters.'}
      </p>
    </div>
  );
}

/** Card grid is rendered client-side now so the search filter can hide
 *  non-matches without a server round-trip. Each card receives the
 *  matched terms (if any) for its slug so the title / description can
 *  show highlighted substrings. */
function CardGrid({
  repos,
  highlightTermsBySlug,
}: {
  repos: RepoSummary[];
  highlightTermsBySlug: Map<string, string[]>;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3">
      {repos.map((repo) => {
        const terms = highlightTermsBySlug.get(repo.slug);
        return (
          <RepoCard
            key={repo.slug}
            repo={repo}
            variant="card"
            highlightTerms={terms}
            className={
              terms ? 'ring-1 ring-yellow-300/60 dark:ring-yellow-500/30' : undefined
            }
          />
        );
      })}
    </div>
  );
}
