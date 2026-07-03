'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  GitFork,
  HardDrive,
  Scale,
  Search,
  Star,
  X,
} from 'lucide-react';
import { TagChip } from './tag-chip';
import { cn } from '@/lib/utils';
import type { RepoSummary } from '@/lib/repo-store';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import { defaultOrderFor, type SortBy, type SortOrder } from '@/lib/repo-filter';

interface RepoListTableProps {
  /** Repos already filtered by tags server-side. The table applies only
   *  text-filter + client-side sort on top. */
  repos: RepoSummary[];
  /** Current sort from `?sort=` URL param — used as the initial SortingState. */
  sortBy: SortBy;
  sortOrder: SortOrder;
}

/** Columns exposed to the WAI-ARIA grid. Tags is NOT a column (multi-value
 *  field, not sortable) but is rendered inline in the row's last cell. */
type ColumnKey = 'name' | 'stars' | 'forks' | 'language' | 'size' | 'license' | 'createdAt';

const COLUMN_IDS: readonly ColumnKey[] = [
  'name',
  'stars',
  'forks',
  'language',
  'size',
  'license',
  'createdAt',
] as const;

/** Per-column responsive visibility (matches the original list-view grid
 *  tracks in `components/repo-list-header.tsx`). Tailwind utility classes;
 *  `''` means "always visible". */
const VISIBILITY: Record<ColumnKey, string> = {
  name: '',
  stars: 'hidden sm:flex',
  forks: 'hidden md:flex',
  language: 'hidden md:flex',
  size: 'hidden lg:flex',
  license: 'hidden lg:flex',
  createdAt: '',
};

/** Tailwind classes that style each column's cell to align with the header. */
const COLUMN_ALIGN: Record<ColumnKey, 'start' | 'end'> = {
  name: 'start',
  stars: 'end',
  forks: 'end',
  language: 'start',
  size: 'end',
  license: 'start',
  createdAt: 'end',
};

/** Grid template — must mirror the header row exactly so columns line up.
 *  The title cell is fluid (`minmax(0, 1fr)`); other tracks are fixed-width. */
const GRID_CLASSES =
  'grid items-center gap-x-3 text-sm border-b border-border/40 last:border-b-0';
const HEADER_GRID_CLASSES =
  'grid items-center gap-x-3 border-b border-border/60 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground';
const RESPONSIVE_TRACKS =
  // mobile: name + createdAt
  'grid-cols-[minmax(0,1fr)_5rem]' +
  // sm: + stars
  ' sm:grid-cols-[minmax(0,1fr)_4rem_5rem]' +
  // md: + forks, language
  ' md:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem_5rem]' +
  // lg: + size, license, tags (8 columns total)
  ' lg:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem_5rem_5rem_5rem_minmax(0,200px)_5rem]';

/** Build the flat list of tag chips for a repo, dimension-stable order. */
function tagsFor(repo: RepoSummary): { dim: Dimension; slug: string }[] {
  const out: { dim: Dimension; slug: string }[] = [];
  for (const dim of ALL_DIMS) for (const slug of repo.tags[dim] ?? []) out.push({ dim, slug });
  return out;
}

/** Fixed row height for virtualization. Matches the visual height the table
 *  already produces with `py-1.5` (6px top + 6px bottom) + 24px line content. */
const ROW_HEIGHT_PX = 36;

/** Buffer rows rendered above and below the visible window so scrolling has no
 *  gaps and click targets just outside the viewport still register. */
const ROW_OVERSCAN = 6;

/** Max height the virtualized grid is allowed to grow to before it scrolls
 *  internally — sized so the table list fits next to the tag sidebar without
 *  pushing the footer/page chrome off-screen on a typical laptop. */
const GRID_MAX_HEIGHT = 'min(70vh, 640px)';

/** TanStack Table column-pinning state for the Name column. We use the
 *  built-in pinning state (no `<ColumnPinning>` component needed) so we can
 *  drive `position: sticky` ourselves via cell class names. */
const PINNED: Record<ColumnKey, 'left' | 'right' | false> = {
  name: 'left',
  stars: false,
  forks: false,
  language: false,
  size: false,
  license: false,
  createdAt: false,
};

export function RepoListTable({ repos, sortBy, sortOrder }: RepoListTableProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  /* ── Filter (text search) ─────────────────────────────────────────── */
  const [globalFilter, setGlobalFilter] = useState('');

  /* ── Sort (URL-synced) ────────────────────────────────────────────── */
  const initialSorting = useMemo<SortingState>(
    () => [{ id: sortBy, desc: sortOrder === 'desc' }],
    [sortBy, sortOrder],
  );
  const [sorting, setSorting] = useState<SortingState>(initialSorting);

  // If the URL sort param changes externally (back/forward navigation, link
  // from elsewhere), re-sync local state. Comparing by `id + desc` avoids a
  // redundant setState when nothing actually changed.
  useEffect(() => {
    setSorting((prev) => {
      const cur = prev[0];
      if (cur && cur.id === sortBy && cur.desc === (sortOrder === 'desc')) return prev;
      return [{ id: sortBy, desc: sortOrder === 'desc' }];
    });
  }, [sortBy, sortOrder]);

  /** Build a `?sort=` URL preserving the rest of the query string. */
  const buildSortHref = useCallback(
    (by: SortBy, order: SortOrder): string => {
      const sp = new URLSearchParams(searchParams.toString());
      // Treat the default sort as "no param" to keep URLs clean.
      if (by === 'fetchedAt' && order === 'desc') sp.delete('sort');
      else sp.set('sort', `${by}:${order}`);
      const qs = sp.toString();
      return qs ? `/?${qs}` : '/';
    },
    [searchParams],
  );

  /** Apply a new sort: update local state and push the URL. */
  const applySort = useCallback(
    (by: SortBy, order: SortOrder) => {
      setSorting([{ id: by, desc: order === 'desc' }]);
      router.replace(buildSortHref(by, order), { scroll: false });
    },
    [router, buildSortHref],
  );

  const onHeaderActivate = useCallback(
    (columnId: ColumnKey) => {
      const current = sorting[0];
      let order: SortOrder;
      if (current?.id === columnId) {
        // Toggling the active column flips direction.
        order = current.desc ? 'asc' : 'desc';
      } else {
        // New column → use the field's natural default order.
        order = defaultOrderFor(columnId);
      }
      applySort(columnId, order);
    },
    [sorting, applySort],
  );

  /* ── Columns ──────────────────────────────────────────────────────── */
  const columns = useMemo<ColumnDef<RepoSummary>[]>(() => {
    return [
      {
        id: 'name',
        accessorFn: (r) => r.title,
        header: 'Name',
        enableSorting: true,
        sortingFn: 'alphanumeric',
        cell: ({ row }) => {
          const owner = row.original.slug.split('/')[0] ?? '';
          return (
            <div className="flex min-w-0 items-center gap-2">
              {row.original.needsReview && (
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0 text-amber-500"
                  aria-label="Needs review"
                />
              )}
              <span className="min-w-0 flex-1 truncate font-mono text-sm font-semibold">
                {row.original.title}
              </span>
              {owner && (
                <span className="hidden shrink-0 truncate font-mono text-xs text-muted-foreground md:inline">
                  {owner}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'stars',
        accessorFn: (r) => r.stars ?? 0,
        header: 'Stars',
        enableSorting: true,
        sortingFn: 'basic',
        cell: ({ getValue }) => (
          <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            <Star className="h-3 w-3" />
            {formatCount(getValue<number>())}
          </span>
        ),
      },
      {
        id: 'forks',
        accessorFn: (r) => r.forks ?? 0,
        header: 'Forks',
        enableSorting: true,
        sortingFn: 'basic',
        cell: ({ getValue }) => (
          <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            <GitFork className="h-3 w-3" />
            {formatCount(getValue<number>())}
          </span>
        ),
      },
      {
        id: 'language',
        accessorFn: (r) => (r.language ?? '').toLowerCase(),
        header: 'Language',
        enableSorting: true,
        sortingFn: 'alphanumeric',
        cell: ({ getValue }) => (
          <span className="truncate text-xs text-muted-foreground">
            {(getValue<string>() || '') === '' ? '—' : getValue<string>()}
          </span>
        ),
      },
      {
        id: 'size',
        accessorFn: (r) => r.sizeKB ?? 0,
        header: 'Size',
        enableSorting: true,
        sortingFn: 'basic',
        cell: ({ row }) => {
          const kb = row.original.sizeKB;
          return (
            <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
              <HardDrive className="h-3 w-3" />
              {kb != null && kb > 0 ? `${(kb / 1024).toFixed(1)} MB` : '—'}
            </span>
          );
        },
      },
      {
        id: 'license',
        accessorFn: (r) => (r.license ?? '').toLowerCase(),
        header: 'License',
        enableSorting: true,
        sortingFn: 'alphanumeric',
        cell: ({ row }) => (
          <span className="truncate text-xs uppercase text-muted-foreground">
            {row.original.license ?? '—'}
          </span>
        ),
      },
      {
        id: 'createdAt',
        accessorFn: (r) => r.createdAt ?? '',
        header: 'Created',
        enableSorting: true,
        sortingFn: 'alphanumeric',
        cell: ({ row }) => {
          const ca = row.original.createdAt;
          return (
            <span
              className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground"
              title={
                row.original.fetchedAt
                  ? `Created ${formatDate(ca)} · Fetched ${formatDate(row.original.fetchedAt)}`
                  : `Created ${ca ? formatDate(ca) : 'unknown'}`
              }
            >
              {ca ? formatDate(ca) : '—'}
            </span>
          );
        },
      },
    ];
  }, []);

  /* ── Table ────────────────────────────────────────────────────────── */
  const table = useReactTable({
    data: repos,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: (row, _columnId, filterValue) => {
      const q = String(filterValue ?? '').trim().toLowerCase();
      if (!q) return true;
      const r = row.original;
      const haystack = [r.title, r.language ?? '', r.license ?? ''].join(' ').toLowerCase();
      return haystack.includes(q);
    },
  });

  const rows = table.getRowModel().rows;
  const rowCount = rows.length + 1; // +1 for header
  const colCount = COLUMN_IDS.length + 1; // +1 for the Tags column

  /* ── Virtualization (vertical) ────────────────────────────────────── */
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  // Track scroll position with rAF batching so we don't re-render on every
  // pixel of scroll. `scrollTop` is the only state that drives slicing.
  const scrollTopRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  const onGridScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const next = el.scrollTop;
    if (next === scrollTopRef.current) return;
    scrollTopRef.current = next;
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setScrollTop(scrollTopRef.current);
    });
  }, []);

  // Measure the viewport height on mount + on resize so the row window is
  // accurate even when the user resizes the window or the sidebar wraps.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // If the data shrinks (e.g. filter cleared) we may be scrolled past the
  // bottom — snap back so we don't see the dead space.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const max = Math.max(0, rows.length * ROW_HEIGHT_PX - el.clientHeight);
    if (el.scrollTop > max) el.scrollTop = max;
  }, [rows.length]);

  const totalHeight = rows.length * ROW_HEIGHT_PX;
  const startIdx = Math.max(
    0,
    Math.floor(scrollTop / ROW_HEIGHT_PX) - ROW_OVERSCAN,
  );
  const endIdx = Math.min(
    rows.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT_PX) + ROW_OVERSCAN,
  );
  const visibleRows = rows.slice(startIdx, endIdx);
  const topPad = startIdx * ROW_HEIGHT_PX;
  const bottomPad = Math.max(0, totalHeight - topPad - visibleRows.length * ROW_HEIGHT_PX);

  /** Scroll the row at `rowIdx` (1-based, 1 = first data row) into view. */
  const scrollRowIntoView = useCallback((rowIdx: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const rowTop = (rowIdx - 1) * ROW_HEIGHT_PX;
    const rowBottom = rowTop + ROW_HEIGHT_PX;
    if (rowTop < el.scrollTop) {
      el.scrollTop = rowTop;
    } else if (rowBottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = rowBottom - el.clientHeight;
    }
  }, []);

  /* ── Keyboard navigation (roving tabindex on cells) ───────────────── */
  const [focus, setFocus] = useState<{ row: number; col: number } | null>(null);
  // tableRef is the SAME element as scrollRef — we keep both names because
  // `tableRef` describes its role for keyboard nav while `scrollRef` describes
  // its role for virtualization.
  const tableRef = scrollRef;

  const getCellEl = useCallback(
    (row: number, col: number): HTMLElement | null => {
      if (!tableRef.current) return null;
      return tableRef.current.querySelector<HTMLElement>(
        `[data-cell-row="${row}"][data-cell-col="${col}"]`,
      );
    },
    [],
  );

  const focusCell = useCallback(
    (row: number, col: number) => {
      // First make sure the target row is rendered (it sits in the virtual
      // window now since we scrolled it into view).
      if (row >= 1) scrollRowIntoView(row);
      // Wait one frame so the new DOM is in place before we search.
      requestAnimationFrame(() => {
        const el = getCellEl(row, col);
        if (!el) return;
        el.focus();
        setFocus({ row, col });
      });
    },
    [getCellEl, scrollRowIntoView],
  );

  const onTableKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      // Only react when a cell currently has focus. Tab / Shift+Tab pass through
      // so keyboard users can leave the grid the standard way.
      if (!focus) return;
      const lastRow = rows.length; // +1 for the header row
      const lastCol = COLUMN_IDS.length; // last navigable column index
      const cur = focus;

      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          focusCell(Math.min(cur.row + 1, lastRow), cur.col);
          return;
        }
        case 'ArrowUp': {
          e.preventDefault();
          // Allow arrow navigation all the way to the header (row 0).
          focusCell(Math.max(cur.row - 1, 0), cur.col);
          return;
        }
        case 'ArrowRight': {
          e.preventDefault();
          focusCell(cur.row, Math.min(cur.col + 1, lastCol));
          return;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          focusCell(cur.row, Math.max(cur.col - 1, 0));
          return;
        }
        case 'Home': {
          e.preventDefault();
          focusCell(e.ctrlKey ? 1 : cur.row, 0);
          return;
        }
        case 'End': {
          e.preventDefault();
          focusCell(e.ctrlKey ? lastRow : cur.row, lastCol);
          return;
        }
        case 'PageDown': {
          e.preventDefault();
          const jump = Math.max(1, Math.floor((tableRef.current?.clientHeight ?? 0) / ROW_HEIGHT_PX) - 1);
          focusCell(Math.min(cur.row + jump, lastRow), cur.col);
          return;
        }
        case 'PageUp': {
          e.preventDefault();
          const jump = Math.max(1, Math.floor((tableRef.current?.clientHeight ?? 0) / ROW_HEIGHT_PX) - 1);
          focusCell(Math.max(cur.row - jump, 1), cur.col);
          return;
        }
        case 'Enter':
        case ' ': {
          // Activate the row's primary link. Header row (row 0) treats Enter
          // as a sort-toggle.
          e.preventDefault();
          if (cur.row === 0) {
            const headerCell = getCellEl(0, cur.col);
            const colKey = headerCell?.getAttribute('data-col-id') as ColumnKey | null;
            if (colKey) onHeaderActivate(colKey);
            return;
          }
          const dataRow = rows[cur.row - 1];
          if (dataRow) router.push(`/repos/${dataRow.original.slug}`);
          return;
        }
        default:
          return;
      }
    },
    [focus, rows, getCellEl, focusCell, router, onHeaderActivate],
  );

  const onCellFocus = useCallback((row: number, col: number) => {
    setFocus({ row, col });
  }, []);

  /* ── Render ───────────────────────────────────────────────────────── */
  return (
    <div>
      {/* Filter bar */}
      <div className="mb-3 flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            type="text"
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            placeholder="Filter by name, language, license…"
            aria-label="Filter rows by name, language, or license"
            aria-controls="repo-list-grid"
            className="w-full rounded-md border border-input bg-background py-1.5 pl-7 pr-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
          />
        </div>
        {globalFilter && (
          <button
            type="button"
            onClick={() => setGlobalFilter('')}
            className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs hover:bg-accent"
            aria-label="Clear filter"
          >
            <X className="h-3 w-3" />
            Clear
          </button>
        )}
        <span className="text-xs text-muted-foreground" role="status" aria-live="polite">
          {rows.length === repos.length
            ? `${repos.length} ${repos.length === 1 ? 'row' : 'rows'}`
            : `${rows.length} of ${repos.length}`}
        </span>
      </div>

      <div
        id="repo-list-grid"
        ref={scrollRef}
        role="grid"
        aria-label="Repositories"
        aria-rowcount={rowCount}
        aria-colcount={colCount}
        onKeyDown={onTableKeyDown}
        onScroll={onGridScroll}
        // Both axes scroll on the SAME element so `position: sticky` for the
        // header (vertical) and the name column (horizontal) can both find
        // their scrolling ancestor.
        className="overflow-auto rounded-md border bg-card focus:outline-none"
        style={{ maxHeight: GRID_MAX_HEIGHT }}
      >
        {/* Header row — sticky to the top of the vertical scroll so column
            labels stay in view while the user scrolls through rows. */}
        <div
          role="row"
          aria-rowindex={1}
          className={cn(
            HEADER_GRID_CLASSES,
            RESPONSIVE_TRACKS,
            'sticky top-0 z-20 bg-card',
          )}
        >
          {COLUMN_IDS.map((id, idx) => {
            const isActive = sorting[0]?.id === id;
            const order: SortOrder | null = isActive
              ? sorting[0]!.desc
                ? 'desc'
                : 'asc'
              : null;
            const ariaSort = order === 'desc' ? 'descending' : order === 'asc' ? 'ascending' : 'none';
            const align = COLUMN_ALIGN[id];
            const Icon = order === 'desc' ? ArrowDown : order === 'asc' ? ArrowUp : ArrowUpDown;
            const isPinned = PINNED[id] === 'left';
            return (
              <div
                key={id}
                role="columnheader"
                aria-sort={ariaSort}
                aria-colindex={idx + 1}
                tabIndex={focus?.row === 0 && focus.col === idx ? 0 : -1}
                data-cell-row={0}
                data-cell-col={idx}
                data-col-id={id}
                onFocus={() => onCellFocus(0, idx)}
                onClick={() => onHeaderActivate(id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onHeaderActivate(id);
                  }
                }}
                title={`Sort by ${LABELS[id]}${order ? ` (${order})` : ''}`}
                className={cn(
                  VISIBILITY[id],
                  align === 'end' ? 'justify-end' : 'justify-start',
                  'cursor-pointer select-none items-center gap-1 whitespace-nowrap transition-colors hover:text-foreground focus:bg-accent focus:outline-none',
                  isActive && 'text-foreground',
                  // Pinned columns render above scrolling cells and need their
                  // own opaque background.
                  isPinned && 'sticky left-0 z-30 bg-card shadow-[1px_0_0_theme(borderColor)]',
                )}
              >
                <span>{LABELS[id]}</span>
                <Icon
                  aria-hidden
                  className={cn(
                    'h-3 w-3 transition-opacity',
                    isActive ? 'opacity-100' : 'opacity-30',
                  )}
                />
              </div>
            );
          })}
          {/* Tags column header — non-sortable. */}
          <div
            role="columnheader"
            aria-colindex={COLUMN_IDS.length + 1}
            className="hidden justify-end bg-card opacity-60 lg:flex"
          >
            Tags
          </div>
        </div>

        {/* Virtualized body. Top + bottom spacers preserve the natural
            scrollbar height (rows * ROW_HEIGHT_PX) without rendering all of
            them. */}
        {rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground" role="row">
            <span role="gridcell">No rows match the current filter.</span>
          </div>
        ) : (
          <>
            {topPad > 0 && <div aria-hidden style={{ height: topPad }} />}
            {visibleRows.map((row, vIdx) => {
              const repo = row.original;
              const allTags = tagsFor(repo);
              const rIdx = startIdx + vIdx; // 0-based index across all rows
              const rowIdx = rIdx + 2; // +1 for 1-based, +1 for header
              return (
                <div
                  key={repo.slug}
                  role="row"
                  aria-rowindex={rowIdx}
                  aria-label={`${repo.title} — ${repo.stars} stars`}
                  style={{ height: ROW_HEIGHT_PX }}
                  className={cn(GRID_CLASSES, RESPONSIVE_TRACKS, 'hover:bg-accent/30')}
                >
                  {COLUMN_IDS.map((id, cIdx) => {
                    const cell = row.getVisibleCells()[cIdx];
                    const isFocused = focus?.row === rIdx + 1 && focus.col === cIdx;
                    const isName = id === 'name';
                    const isPinned = PINNED[id] === 'left';
                    const content = cell ? flexRender(cell.column.columnDef.cell, cell.getContext()) : null;
                    return (
                      <div
                        key={id}
                        role="gridcell"
                        aria-colindex={cIdx + 1}
                        tabIndex={isFocused ? 0 : -1}
                        data-cell-row={rIdx + 1}
                        data-cell-col={cIdx}
                        data-col-id={id}
                        onFocus={() => onCellFocus(rIdx + 1, cIdx)}
                        onKeyDown={(e) => {
                          // Forward to table-level handler so keyboard nav is
                          // consistent regardless of which cell received the key.
                          onTableKeyDown(e);
                        }}
                        onClick={() => {
                          // Click on any cell navigates to the repo (matches
                          // the previous "whole row is a link" affordance).
                          if (!isName) router.push(`/repos/${repo.slug}`);
                        }}
                        className={cn(
                          VISIBILITY[id],
                          'min-w-0 cursor-pointer items-center focus:bg-accent focus:outline-none',
                          isName && 'min-w-0',
                          // Pinned cells get an opaque background so scrolling
                          // content doesn't bleed under them, and a soft right
                          // border to separate from the scrollable area.
                          isPinned && 'sticky left-0 z-10 bg-card shadow-[1px_0_0_theme(borderColor)]',
                        )}
                      >
                        {isName ? (
                          <Link
                            href={`/repos/${repo.slug}`}
                            className="block min-w-0 focus:outline-none"
                            // We do NOT focus the inner anchor — focus stays on
                            // the gridcell so the roving tabindex continues to
                            // work. The anchor is reachable via Enter.
                          >
                            {content}
                          </Link>
                        ) : (
                          content
                        )}
                      </div>
                    );
                  })}
                  {/* Tags cell — not a TanStack column (multi-value). */}
                  <div
                    role="gridcell"
                    aria-colindex={COLUMN_IDS.length + 1}
                    tabIndex={focus?.row === rIdx + 1 && focus.col === COLUMN_IDS.length ? 0 : -1}
                    data-cell-row={rIdx + 1}
                    data-cell-col={COLUMN_IDS.length}
                    data-col-id="tags"
                    onFocus={() => onCellFocus(rIdx + 1, COLUMN_IDS.length)}
                    onClick={() => router.push(`/repos/${repo.slug}`)}
                    className="hidden min-w-0 cursor-pointer flex-wrap items-center justify-end gap-1 focus:bg-accent focus:outline-none lg:flex"
                  >
                    {allTags.slice(0, 3).map((t) => (
                      <TagChip key={`${t.dim}:${t.slug}`} dimension={t.dim} slug={t.slug} />
                    ))}
                    {allTags.length > 3 && (
                      <span className="self-center text-[10px] text-muted-foreground">
                        +{allTags.length - 3}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {bottomPad > 0 && <div aria-hidden style={{ height: bottomPad }} />}
          </>
        )}
      </div>
    </div>
  );
}

const LABELS: Record<ColumnKey, string> = {
  name: 'Name',
  stars: 'Stars',
  forks: 'Forks',
  language: 'Language',
  size: 'Size',
  license: 'License',
  createdAt: 'Created',
};

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toString();
}

function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
