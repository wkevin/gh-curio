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
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpDown, GitFork, Scale, Star } from 'lucide-react';
import { TagChip } from './tag-chip';
import { Highlight } from './highlight';
import { cn } from '@/lib/utils';
import type { RepoSummary } from '@/lib/repo-store';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import type { ClientTag as Tag } from '@/lib/taxonomy-schema';
import { defaultOrderFor, type SortBy, type SortOrder } from '@/lib/repo-filter';
import {
  SHORTCUT_EVENT,
  type ShortcutEventDetail,
} from '@/lib/shortcut-map';

interface RepoListTableProps {
  /** Repos already filtered by tags (server) AND full-text search
   *  (`components/repo-explorer.tsx`). The table only applies
   *  client-side sort. */
  repos: RepoSummary[];
  /** Current sort from `?sort=` URL param — used as the initial SortingState. */
  sortBy: SortBy;
  sortOrder: SortOrder;
  /** Map of slug → query terms that matched this row in the search
   *  index. Used to render `<mark>` highlights on the Name cell. The
   *  table doesn't show description / body, so highlighting elsewhere
   *  would be invisible. */
  highlightTermsBySlug?: Map<string, string[]>;
  /** UC-13-01 (upgrade 2026-07-16) — shared `(dim, slug) → { slug,
   *  name_i18n, parent }` lookup, built server-side from
   *  `taxonomy.tags`. Carries the displayName + parent metadata each
   *  TagChip needs to render the path-style chip. */
  tagMap?: Record<string, Pick<Tag, 'slug' | 'name_i18n' | 'parent'>>;
}

/** Columns exposed to the WAI-ARIA grid. Tags is NOT a column (multi-value
 *  field, not sortable) but is rendered inline in the row's last cell.
 *
 *  Language & size used to be columns here; the user-requested "lean
 *  list view" dropped them — they're still on the card variant and on
 *  `SortBy` for programmatic sort. */
type ColumnKey = 'name' | 'stars' | 'forks' | 'license' | 'createdAt';

const COLUMN_IDS: readonly ColumnKey[] = [
  'name',
  'stars',
  'forks',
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
  license: 'hidden lg:flex',
  createdAt: '',
};

/** Tailwind classes that style each column's cell to align with the header. */
const COLUMN_ALIGN: Record<ColumnKey, 'start' | 'end'> = {
  name: 'start',
  stars: 'end',
  forks: 'end',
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
  // md: + forks
  ' md:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem]' +
  // lg: + license + tags (6 columns total). The tags track is 320px on
  // purpose: with `showDim={false}` chips at typical 5-15-char slugs
  // (~70-115px each), 3 chips + counter fit without clipping. Longer
  // slugs overflow horizontally and the grid's outer `overflow-auto`
  // surfaces a scrollbar instead of clipping.
  ' lg:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem_5rem_minmax(0,320px)]';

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
  license: false,
  createdAt: false,
};

export function RepoListTable({
  repos,
  sortBy,
  sortOrder,
  highlightTermsBySlug,
  tagMap,
}: RepoListTableProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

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
        header: '名称',
        enableSorting: true,
        sortingFn: 'alphanumeric',
        cell: ({ row }) => {
          const owner = row.original.slug.split('/')[0] ?? '';
          const terms = highlightTermsBySlug?.get(row.original.slug);
          return (
            <div className="flex min-w-0 items-center gap-2">
              {row.original.needsReview && (
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0 text-amber-500"
                  aria-label="需要复核"
                />
              )}
              <span className="hidden shrink-0 truncate font-mono text-xs text-muted-foreground md:inline">
                {owner}/
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-sm font-semibold">
                <Highlight text={row.original.title} terms={terms} />
              </span>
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
          <span className="flex w-full items-center justify-end gap-1 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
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
          <span className="flex w-full items-center justify-end gap-1 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            <GitFork className="h-3 w-3" />
            {formatCount(getValue<number>())}
          </span>
        ),
      },
      {
        id: 'license',
        accessorFn: (r) => (r.license ?? '').toLowerCase(),
        header: 'License',
        enableSorting: true,
        sortingFn: 'alphanumeric',
        cell: ({ row }) => (
          <span className="block w-full truncate text-center text-xs uppercase text-muted-foreground">
            {row.original.license ?? '—'}
          </span>
        ),
      },
      {
        id: 'createdAt',
        accessorFn: (r) => r.createdAt ?? '',
        header: '创建时间',
        enableSorting: true,
        sortingFn: 'alphanumeric',
        cell: ({ row }) => {
          const ca = row.original.createdAt;
          return (
            <span
              className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground"
              title={
                row.original.fetchedAt
                  ? `创建 ${formatDate(ca)} · 抓取 ${formatDate(row.original.fetchedAt)}`
                  : `创建 ${ca ? formatDate(ca) : '未知'}`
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
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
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

  // IF-04-04 — preserve the user's scroll position across filter changes.
  // The previous implementation clamped `scrollTop` to `max`, which (when
  // the new data was much shorter than the old) jumped all the way back
  // to row 0 — context lost. We instead preserve the **first visible row
  // index** so the user stays anchored to roughly the same content; if
  // the preserved index is past the new end, we clamp to the last
  // visible row instead.
  //
  // On initial mount scrollTop is 0 so we no-op (no preservation needed
  // and no risk of a stale ref).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollTop === 0) return;
    const oldFirstVisible = Math.floor(el.scrollTop / ROW_HEIGHT_PX);
    const targetIdx = Math.min(oldFirstVisible, Math.max(0, rows.length - 1));
    const newMax = Math.max(0, rows.length * ROW_HEIGHT_PX - el.clientHeight);
    el.scrollTop = Math.min(targetIdx * ROW_HEIGHT_PX, newMax);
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

  /* ── Global shortcut integration (M12-T1) ─────────────────────────── */
  // The keyboard-shortcut listener runs once at the layout root and fires
  // `kbd:shortcut` CustomEvents on `window`. We translate those into
  // cell-focus updates here so the existing roving-tabindex machinery
  // (and its scroll-into-view side effect) stays the single source of
  // truth for "which row is selected".
  //
  // We intentionally do NOT preventDefault inside the listener — the
  // global handler already swallowed the keystroke before we got here.
  useEffect(() => {
    if (rows.length === 0) return;
    const lastRow = rows.length; // 1-based; row 0 is the header
    const lastCol = COLUMN_IDS.length;
    const clampCol = (c: number | undefined): number =>
      c == null ? 0 : Math.max(0, Math.min(c, lastCol));

    function onShortcut(e: Event) {
      const detail = (e as CustomEvent<ShortcutEventDetail>).detail;
      if (!detail) return;
      switch (detail.action) {
        case 'list-down': {
          const cur = focus?.row ?? 0;
          focusCell(Math.min(cur + 1, lastRow), clampCol(focus?.col));
          return;
        }
        case 'list-up': {
          const cur = focus?.row ?? 1;
          focusCell(Math.max(cur - 1, 1), clampCol(focus?.col));
          return;
        }
        case 'list-top': {
          focusCell(1, clampCol(focus?.col));
          return;
        }
        case 'list-bottom': {
          focusCell(lastRow, clampCol(focus?.col));
          return;
        }
        case 'open-current': {
          // If nothing is focused yet, default to the first data row so
          // hitting `o` from a cold page still does something useful.
          const rIdx = (focus?.row ?? 1) - 1;
          const dataRow = rows[Math.max(0, Math.min(rIdx, rows.length - 1))];
          if (dataRow) router.push(`/repos/${dataRow.original.slug}`);
          return;
        }
        default:
          return;
      }
    }

    window.addEventListener(SHORTCUT_EVENT, onShortcut);
    return () => window.removeEventListener(SHORTCUT_EVENT, onShortcut);
  }, [rows, focus, focusCell, router]);

  /* ── Render ───────────────────────────────────────────────────────── */
  return (
    <div>
      <div
        id="repo-list-grid"
        ref={scrollRef}
        role="grid"
        aria-label="仓库列表"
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
            'sticky top-0 z-20 bg-card px-3',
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
                title={`按 ${LABELS[id]} 排序${order ? `（${order === 'asc' ? '升序' : '降序'}）` : ''}`}
                className={cn(
                  VISIBILITY[id],
                  align === 'end' ? 'justify-end' : 'justify-start',
                  // `flex` (not `inline-flex`) so the columnheader fills its
                  // grid track — required for the pinned column's sticky
                  // shadow to span full cell height. Without `flex`, the
                  // `items-center gap-1` utilities are no-ops and the inner
                  // `<span>` + sort `<Icon>` stack as block elements, causing
                  // the visible "label <br> arrow" line break.
                  'flex cursor-pointer select-none items-center gap-1 whitespace-nowrap transition-colors hover:text-foreground focus:bg-accent focus:outline-none',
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
          {/* Tags column header — non-sortable. `whitespace-nowrap` so the
               label never breaks (the user explicitly asked for "header
               不能换行"). */}
          <div
            role="columnheader"
            aria-colindex={COLUMN_IDS.length + 1}
            className="hidden justify-end whitespace-nowrap bg-card opacity-60 lg:flex"
          >
            标签
          </div>
        </div>

        {/* Virtualized body. Top + bottom spacers preserve the natural
            scrollbar height (rows * ROW_HEIGHT_PX) without rendering all of
            them. */}
        {rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground" role="row">
            <span role="gridcell">没有仓库匹配当前筛选条件。</span>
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
                  className={cn(GRID_CLASSES, RESPONSIVE_TRACKS, 'px-3 hover:bg-accent/30')}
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
                  {/* Tags cell — not a TanStack column (multi-value). The
                       cell is `flex-nowrap` (default for `flex`) so chips
                       never wrap to a second row — wrapping inside
                       `ROW_HEIGHT_PX=36` was the root cause of the "chip
                       overlap" symptom (the wrapped row visually bled into
                       the next row). Each chip is `shrink-0 whitespace-nowrap`
                       so it keeps intrinsic width and its slug never breaks.
                       The 320px column at lg comfortably holds 3 chips at
                       typical slugs; pathological long-slug repos overflow
                       horizontally and the grid's `overflow-auto` shows a
                       scrollbar instead of clipping them. `title` exposes
                       the full set for hover / keyboard users. */}
                  <div
                    role="gridcell"
                    aria-colindex={COLUMN_IDS.length + 1}
                    tabIndex={focus?.row === rIdx + 1 && focus.col === COLUMN_IDS.length ? 0 : -1}
                    data-cell-row={rIdx + 1}
                    data-cell-col={COLUMN_IDS.length}
                    data-col-id="tags"
                    onFocus={() => onCellFocus(rIdx + 1, COLUMN_IDS.length)}
                    onClick={() => router.push(`/repos/${repo.slug}`)}
                    title={allTags.map((t) => `${t.dim}:${t.slug}`).join(', ')}
                    className="hidden min-w-0 cursor-pointer items-center justify-end gap-1 whitespace-nowrap focus:bg-accent focus:outline-none lg:flex"
                  >
                    {allTags.slice(0, 4).map((t) => (
                      <TagChip
                        key={`${t.dim}:${t.slug}`}
                        dimension={t.dim}
                        slug={t.slug}
                        tagMap={tagMap}
                        // List view: drop the `dim:` prefix — chip color
                        // already conveys the dimension, and the prefix
                        // doubled each chip's text width in the 200px column.
                        showDim={false}
                        // `shrink-0 + whitespace-nowrap` keeps each chip at
                        // intrinsic width and prevents the slug from breaking
                        // mid-text. The 320px lg column holds 4 chips; rare
                        // long-slug overflows are clipped by the parent's
                        // horizontal scrollbar, not by `overflow-hidden`
                        // here (which would hide chips from the user).
                        className="shrink-0 whitespace-nowrap"
                      />
                    ))}
                    {allTags.length > 4 && (
                      <span className="shrink-0 self-center text-[10px] text-muted-foreground">
                        +{allTags.length - 4}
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
  name: '名称',
  stars: 'Stars',
  forks: 'Forks',
  license: 'License',
  createdAt: '创建时间',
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
