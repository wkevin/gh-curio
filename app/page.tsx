import Link from 'next/link';
import { ArrowRight, Sparkles, LayoutGrid, List, ArrowUpDown } from 'lucide-react';
import { listReposAction } from '@/server/actions/repos';
import { loadTaxonomy } from '@/lib/taxonomy';
import {
  filterRepos,
  parseSelection,
  parseSort,
  sortRepos,
  type Selection,
  type SortBy,
  type SortOrder,
} from '@/lib/repo-filter';
import { RepoCard } from '@/components/repo-card';
import { TagFilterBar } from '@/components/tag-filter-bar';
import { cn } from '@/lib/utils';

type SearchParams = Promise<{ tag?: string | string[]; view?: string; sort?: string }>;
type ViewMode = 'card' | 'list';

const SORT_LABELS: Record<SortBy, string> = {
  fetchedAt: 'Fetched',
  createdAt: 'Created',
  stars: 'Stars',
  name: 'Name',
};

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const view: ViewMode = sp.view === 'list' ? 'list' : 'card';
  const sort = parseSort(sp.sort);
  const [repos, taxonomy] = await Promise.all([listReposAction(), loadTaxonomy()]);

  const selection: Selection = parseSelection(sp.tag);
  const filtered = filterRepos(repos, selection);
  const sorted = sortRepos(filtered, sort.by, sort.order);

  // Tags from taxonomy (excludes any malformed entries)
  const tagList = taxonomy.tags.map((t) => ({
    slug: t.slug,
    dimension: t.dimension,
    name: t.name,
  }));

  // Preserve tag filter + view when switching sort modes.
  const linkWith = (next: Partial<{ view: ViewMode; sort: string }>) => {
    const params = new URLSearchParams();
    if (sp.tag) {
      const tags = Array.isArray(sp.tag) ? sp.tag : [sp.tag];
      for (const t of tags) params.append('tag', t);
    }
    if (next.view && next.view !== 'card') params.set('view', next.view);
    if (next.sort) params.set('sort', next.sort);
    const qs = params.toString();
    return qs ? `/?${qs}` : '/';
  };

  return (
    <div className="mx-auto max-w-screen-2xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Repos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {repos.length === 0
              ? 'Your knowledge base is empty.'
              : `${repos.length} tracked repo${repos.length === 1 ? '' : 's'} across 4 tag dimensions.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SortMenu
            current={sort.by}
            order={sort.order}
            buildHref={(by) => {
              const order = by === sort.by ? (sort.order === 'desc' ? 'asc' : 'desc') : by === 'name' ? 'asc' : 'desc';
              return linkWith({ view, sort: `${by}:${order}` });
            }}
          />
          <ViewToggle current={view} cardHref={linkWith({ view: 'card' })} listHref={linkWith({ view: 'list' })} />
          <Link
            href="/repos/new"
            className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90"
          >
            <Sparkles className="h-4 w-4" />
            Add a repo
          </Link>
        </div>
      </header>

      {repos.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          {/* Sidebar — sticky on lg+. Sticky depends on no ancestor having overflow: hidden. */}
          <aside className="lg:sticky lg:top-16 lg:self-start">
            <TagFilterBar
              tags={tagList}
              selection={selection}
              totalCount={repos.length}
              filteredCount={filtered.length}
            />
          </aside>

          <section>
            {filtered.length === 0 ? (
              <NoMatchState onClear={selection} />
            ) : view === 'list' ? (
              <div className="flex flex-col gap-1">
                {sorted.map((repo) => (
                  <RepoCard key={repo.slug} repo={repo} variant="list" />
                ))}
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3">
                {sorted.map((repo) => (
                  <RepoCard key={repo.slug} repo={repo} variant="card" />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function SortMenu({
  current,
  order,
  buildHref,
}: {
  current: SortBy;
  order: SortOrder;
  buildHref: (by: SortBy) => string;
}) {
  return (
    <div
      role="group"
      aria-label="Sort by"
      className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-1 text-xs"
    >
      <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      <span className="text-muted-foreground">Sort</span>
      {(Object.keys(SORT_LABELS) as SortBy[]).map((by) => {
        const active = current === by;
        const indicator = active ? (order === 'desc' ? '↓' : '↑') : '';
        return (
          <Link
            key={by}
            href={buildHref(by)}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'rounded px-1.5 py-0.5 transition-colors',
              active
                ? 'bg-foreground text-background'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {SORT_LABELS[by]}
            {indicator && <span className="ml-0.5">{indicator}</span>}
          </Link>
        );
      })}
    </div>
  );
}

function ViewToggle({
  current,
  cardHref,
  listHref,
}: {
  current: ViewMode;
  cardHref: string;
  listHref: string;
}) {
  return (
    <div
      role="group"
      aria-label="View mode"
      className="inline-flex rounded-md border bg-card p-0.5"
    >
      <Link
        href={cardHref}
        aria-current={current === 'card' ? 'page' : undefined}
        className={cn(
          'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors',
          current === 'card'
            ? 'bg-foreground text-background'
            : 'text-muted-foreground hover:text-foreground',
        )}
        title="Card view"
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        Cards
      </Link>
      <Link
        href={listHref}
        aria-current={current === 'list' ? 'page' : undefined}
        className={cn(
          'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors',
          current === 'list'
            ? 'bg-foreground text-background'
            : 'text-muted-foreground hover:text-foreground',
        )}
        title="List view"
      >
        <List className="h-3.5 w-3.5" />
        List
      </Link>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border bg-card p-12 text-center">
      <Sparkles className="mx-auto h-10 w-10 text-muted-foreground" />
      <h2 className="mt-4 text-lg font-semibold">No repos tracked yet</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Add your first repo to get started. We&apos;ll fetch metadata from GitHub and ask Claude to
        suggest tags.
      </p>
      <Link
        href="/repos/new"
        className="mt-6 inline-flex items-center gap-1.5 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
      >
        <Sparkles className="h-4 w-4" />
        Add your first repo
        <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}

function NoMatchState({ onClear }: { onClear: Selection }) {
  return (
    <div className="rounded-xl border bg-card p-12 text-center">
      <h2 className="text-lg font-semibold">No matches</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        No repos match the current tag filter. Try removing some filters.
      </p>
      {Object.keys(onClear).length > 0 && (
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          Clear filters
        </Link>
      )}
    </div>
  );
}