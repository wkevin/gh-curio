'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Plus, Search, X } from 'lucide-react';
import { RepoCard } from './repo-card';
import { RepoListTable } from './repo-list-table';
import { CompareBar } from './compare-bar';
import { RepoExportDialog } from './repo-export-dialog';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/i18n/locale-client';
import type { RepoSummary, RepoSearchDoc } from '@/lib/repo-store';
import type { ClientTag as Tag } from '@/lib/taxonomy-schema';
import { sortRepos, type SortBy, type SortOrder } from '@/lib/repo-filter';
import {
  buildSearchIndex,
  filterReposByHits,
  hitTermsBySlug,
  searchRepos,
} from '@/lib/search';
import {
  SHORTCUT_EVENT,
  type ShortcutEventDetail,
} from '@/lib/shortcut-map';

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
  /** UC-13-01 (upgrade 2026-07-16) — shared `(dim, slug) → { slug,
   *  name_i18n, parent }` lookup, built server-side from
   *  `taxonomy.tags` in `app/page.tsx`. The card / table have no
   *  per-chip `tag` prop, so this map is what each TagChip needs
   *  to resolve its displayName path. */
  tagMap?: Record<string, Pick<Tag, 'slug' | 'name_i18n'>>;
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
  tagMap,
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

  // M12-T1: pressing `/` (or Cmd/Ctrl+K) anywhere on the page should focus
  // the search input. We listen on `window` and pull focus via a ref so
  // the listener survives the input being remounted across page navigations.
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    function onShortcut(e: Event) {
      const detail = (e as CustomEvent<ShortcutEventDetail>).detail;
      if (detail?.action !== 'focus-search') return;
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
    window.addEventListener(SHORTCUT_EVENT, onShortcut);
    return () => window.removeEventListener(SHORTCUT_EVENT, onShortcut);
  }, []);

  // UC-01-06 — compare selection. A transient set of slugs the user ticks to
  // line up side-by-side. Backed by sessionStorage so it survives navigation
  // to a detail page and back, but is cleared when the browser tab closes
  // (it's a throwaway decision aid, not a tag preset). Capped at MAX_COMPARE.
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(COMPARE_KEY);
      if (raw) setCompareSlugs(JSON.parse(raw) as string[]);
    } catch {
      /* private mode / corrupt → empty selection */
    }
  }, []);
  const persistCompare = useCallback((next: string[]) => {
    setCompareSlugs(next);
    try {
      sessionStorage.setItem(COMPARE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);
  const toggleCompare = useCallback(
    (slug: string) => {
      setCompareSlugs((prev) => {
        const next = prev.includes(slug)
          ? prev.filter((s) => s !== slug)
          : prev.length >= MAX_COMPARE
            ? prev // at cap — ignore the add
            : [...prev, slug];
        try {
          sessionStorage.setItem(COMPARE_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [],
  );
  const clearCompare = useCallback(() => persistCompare([]), [persistCompare]);
  const compareSet = useMemo(() => new Set(compareSlugs), [compareSlugs]);

  // UC-19-01 — export dialog state. Open via the toolbar's Export
  // button; on close the dialog unmounts and forgets its column /
  // format selections (no persistence per IF-22-01).
  const [exportOpen, setExportOpen] = useState(false);

  // UC-07-06 — locale is read by THIS component so its inner CardGrid /
  // RepoCard / TagChip chain re-renders on toggle without waiting for the
  // server round-trip. The `t()` helper is available too but the search
  // placeholder / empty-state copy stays as hardcoded zh for now (a future
  // i18n sweep covers them — see the Backlog note).
  const { locale } = useLocale();

  return (
    <div>
      <SearchBar
        query={query}
        onChange={setQuery}
        visibleCount={visible.length}
        totalCount={repos.length}
        inputRef={searchInputRef}
        onExport={() => setExportOpen(true)}
        canExport={visible.length > 0}
      />

      {visible.length === 0 ? (
        <NoSearchHits hasQuery={query.trim().length > 0} />
      ) : view === 'list' ? (
        <RepoListTable
          repos={visible}
          sortBy={sortBy}
          sortOrder={sortOrder}
          highlightTermsBySlug={termsBySlug}
          tagMap={tagMap}
          locale={locale}
        />
      ) : (
        <CardGrid
          repos={visible}
          highlightTermsBySlug={termsBySlug}
          tagMap={tagMap}
          selected={compareSet}
          atCap={compareSlugs.length >= MAX_COMPARE}
          onToggleCompare={toggleCompare}
          locale={locale}
        />
      )}

      <CompareBar slugs={compareSlugs} max={MAX_COMPARE} onClear={clearCompare} />

      {/*
        UC-19-01: the export dialog opens with the current `visible`
        array as a snapshot. Closing the dialog discards column /
        format selection — no persistence per IF-22-01.
      */}
      {exportOpen && (
        <RepoExportDialog
          repos={visible}
          onClose={() => setExportOpen(false)}
        />
      )}
    </div>
  );
}

/** sessionStorage key + cap for the compare selection (UC-01-06). */
const COMPARE_KEY = 'curio.compare';
const MAX_COMPARE = 4;

/* ────────────────────────────────────────────────────────────────────────── */
/*  Sub-components                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

function SearchBar({
  query,
  onChange,
  visibleCount,
  totalCount,
  inputRef,
  onExport,
  canExport,
}: {
  query: string;
  onChange: (v: string) => void;
  visibleCount: number;
  totalCount: number;
  inputRef?: React.Ref<HTMLInputElement>;
  onExport: () => void;
  canExport: boolean;
}) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <div className="relative flex-1">
        <Search
          className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onChange(e.target.value)}
          placeholder="搜索标题、描述、笔记…"
          aria-label="跨标题、描述、笔记的全文本搜索"
          className="w-full rounded-md border border-input bg-background py-1.5 pl-7 pr-2 text-sm placeholder:text-muted-foreground focus:outline-none"
        />
      </div>
      {query && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs hover:bg-accent focus:outline-none"
          aria-label="清空搜索"
        >
          <X className="h-3 w-3" />
          清空
        </button>
      )}
      <span
        className="text-xs text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        {query.trim()
          ? `${visibleCount} / ${totalCount}`
          : `共 ${totalCount} 个仓库`}
      </span>
      {/*
        UC-19-01 — Export button is always visible; disabled when
        there's nothing to export (no repos match the current
        filter). Same affordance surface as the rest of the search
        bar so the user doesn't have to hunt for it.
      */}
      <button
        type="button"
        onClick={onExport}
        disabled={!canExport}
        className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none"
        aria-label="导出当前结果"
        title="导出当前结果为 md / csv / txt"
      >
        <Download className="h-3 w-3" />
        导出
      </button>
    </div>
  );
}

function NoSearchHits({ hasQuery }: { hasQuery: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-12 text-center">
      <h2 className="text-lg font-semibold">没有匹配的仓库</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {hasQuery
          ? '没有仓库匹配当前搜索。换个关键词或清空搜索框试试。'
          : '没有仓库匹配当前 tag 筛选。可以去掉一些筛选条件再试。'}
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
  tagMap,
  selected,
  atCap,
  onToggleCompare,
  locale,
}: {
  repos: RepoSummary[];
  highlightTermsBySlug: Map<string, string[]>;
  tagMap?: Record<string, Pick<Tag, 'slug' | 'name_i18n'>>;
  selected: Set<string>;
  atCap: boolean;
  onToggleCompare: (slug: string) => void;
  /** UC-07-06 — forwarded to RepoCard → TagChip for instant locale re-render. */
  locale: string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3">
      {repos.map((repo) => {
        const terms = highlightTermsBySlug.get(repo.slug);
        const isSelected = selected.has(repo.slug);
        // Only disable the ADD affordance at cap; a selected card can always
        // be unticked.
        const disabled = atCap && !isSelected;
        return (
          <div key={repo.slug} className="relative">
            <RepoCard
              repo={repo}
              variant="card"
              highlightTerms={terms}
              tagMap={tagMap}
              locale={locale}
              className={cn(
                terms ? 'ring-1 ring-yellow-300/60 dark:ring-yellow-500/30' : undefined,
                isSelected && 'ring-2 ring-foreground/40',
              )}
            />
            {/* UC-01-06 — compare checkbox overlay. Sits on top of the card's
                full-surface <Link>; stopPropagation + preventDefault keep a
                tick from navigating to the detail page. The empty state
                shows a `+` icon (instead of a blank box) so the
                affordance reads as "add" — the previous hollow-square
                was frequently mistaken for a list-select checkbox. */}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!disabled) onToggleCompare(repo.slug);
              }}
              disabled={disabled}
              aria-pressed={isSelected}
              aria-label={isSelected ? `取消对比 ${repo.slug}` : `加入对比 ${repo.slug}`}
              title={
                disabled
                  ? '最多对比 4 个'
                  : isSelected
                    ? '取消对比'
                    : '加入对比(最多 4 个,底部出现"对比"按钮)'
              }
              className={cn(
                'absolute right-3 top-3 z-10 flex h-6 w-6 items-center justify-center rounded border transition-colors focus:outline-none',
                isSelected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-muted-foreground/30 bg-background/80 text-muted-foreground hover:border-primary hover:text-primary',
                disabled && 'cursor-not-allowed opacity-40',
              )}
            >
              {isSelected ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}
