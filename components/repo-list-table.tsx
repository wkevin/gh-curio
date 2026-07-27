'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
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
  tagMap?: Record<string, Pick<Tag, 'slug' | 'name_i18n'>>;
  /** UC-07-06 — forwarded to inner TagChips for instant locale re-render. */
  locale?: string;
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
 *  The title cell is fluid (shinks freely) but capped so wide viewports
 *  don't waste horizontal space on a single line. Earlier rounds using
 *  `min-content` for the min end proved too generous — monospace slugs
 *  treat the whole string as one unbreakable token so min-content
 *  tracks at 200-300px even for "narrow" names. Using `0` for the min
 *  end + a tight fixed cap (16-20rem) gives the visual "hug-content up
 *  to N" we want. Other tracks are fixed-width. */
const GRID_CLASSES =
  'grid items-center gap-x-3 text-sm border-b border-border/40 last:border-b-0';
const HEADER_GRID_CLASSES =
  'grid items-center gap-x-3 border-b border-border/60 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground';
const RESPONSIVE_TRACKS =
  // mobile: name + createdAt (1fr-fluid, no cap; viewport is narrow so it
  // can't be greedy anyway)
  'grid-cols-[minmax(0,1fr)_5rem]' +
  // sm: + stars (name capped at 16rem ≈ 256px)
  ' sm:grid-cols-[minmax(0,16rem)_4rem_5rem]' +
  // md: + forks (name capped at 20rem ≈ 320px)
  ' md:grid-cols-[minmax(0,20rem)_4rem_4rem_5rem]' +
  // lg: + license + tags (name capped at 22rem ≈ 352px). The tags track
  // is 320px so 3 chips + counter fit. Total fixed tracks = 4+4+5+5+320
  // ≈ 384+320 = ~544px, name caps at ~352px, gap 0.75rem*5 ≈ 60px —
  // still gives ~150px of negative space that the grid distributes
  // back into the gap (which the design tolerates; the alternative was
  // empty right-edge whitespace).
  ' lg:grid-cols-[minmax(0,22rem)_4rem_4rem_5rem_5rem_minmax(0,320px)]';

/** Build the flat list of tag chips for a repo, dimension-stable order. */
function tagsFor(repo: RepoSummary): { dim: Dimension; slug: string }[] {
  const out: { dim: Dimension; slug: string }[] = [];
  for (const dim of ALL_DIMS) for (const slug of repo.tags[dim] ?? []) out.push({ dim, slug });
  return out;
}

/** Fixed row height. Matches the visual height the table already produces
 *  with `py-1.5` (6px top + 6px bottom) + 24px line content. */
const ROW_HEIGHT_PX = 36;

/**
 * IF-01-07 / UC-01-02 优化升级 — window virtualization.
 *
 * Below the threshold every row stays in the DOM (byte-identical to the old
 * behaviour — zero regression risk for the common case). At/above it, only
 * a scroll-derived window of rows renders, with top/bottom spacer divs
 * holding the full scroll height so the PAGE keeps its single native
 * scrollbar (派系 A / DA-23). Keyboard nav still works because the render
 * window is unioned with the focused row (see the render body), so the
 * focused cell is always mounted and reachable.
 *
 * Threshold is intentionally low (50) so the optimization kicks in for
 * realistic early-stage collections (a fresh user can land here with 60+ repos
 * after a single "import starred list" session). The window keeps at most
 * ~40 + overscan rows mounted regardless of total list size, so a 5,000-repo
 * collection renders the same DOM cost as a 60-repo one.
 */
const VIRTUALIZE_THRESHOLD = 50;
const OVERSCAN_ROWS = 8;
/** Approx sticky-header height in doc coords for the first-visible-row calc. */
const HEADER_H_PX = ROW_HEIGHT_PX;

/**
 * Pure window math for virtualization (exported for unit tests — jsdom can't
 * measure layout). Given the page scroll position, the row-body's document
 * top, the viewport height and the total row count, returns the [start, end)
 * row range to render (with overscan, clamped to bounds).
 */
export function computeRowWindow(params: {
  scrollY: number;
  bodyTopDoc: number;
  viewportH: number;
  rowCount: number;
  rowHeight?: number;
  overscan?: number;
}): { start: number; end: number } {
  const rowHeight = params.rowHeight ?? ROW_HEIGHT_PX;
  const overscan = params.overscan ?? OVERSCAN_ROWS;
  const first = Math.floor((params.scrollY - params.bodyTopDoc) / rowHeight);
  const count = Math.ceil(params.viewportH / rowHeight);
  const start = Math.max(0, first - overscan);
  const end = Math.min(params.rowCount, Math.max(first + count + overscan, start + 1));
  return { start, end };
}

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
  locale,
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
            // Cell content double-capped: grid track at lg caps at
            // 22rem (~352px); inner cell content cap of `max-w-md`
            // (28rem) on top catches older browsers / edge cases
            // where the grid track didn't honor the minmax cap. The
            // wrap layout uses `flex flex-nowrap items-center` so a long
            // owner/name has to truncate before it grows the column.
            <div className="flex w-full min-w-0 max-w-md items-center gap-2 overflow-hidden">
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

  /* ── Scroll container ref (single page scroll — IF-01-07 / DA-23) ─── */
  // The grid no longer scrolls internally: the whole page owns the single
  // native scrollbar (派系 A). We keep the ref only to resolve cell
  // elements for the roving-tabindex keyboard nav AND to seed the
  // window-virtualization math with the grid's document top. Above
  // VIRTUALIZE_THRESHOLD the rendered window is `rows.slice(startIdx,
  // endIdx)` with top/bottom spacers preserving the full scroll height;
  // below the threshold every row stays in the DOM.
  const scrollRef = useRef<HTMLDivElement>(null);

  /* ── Window virtualization (IF-01-07 / UC-01-02 优化升级) ─────────────── */
  // Only large lists virtualize; small lists render every row as before.
  const virtualize = rows.length > VIRTUALIZE_THRESHOLD;

  // Scroll-derived window. Seeded with a sensible first-paint slice so SSR /
  // pre-measurement render isn't blank; the effect narrows it to the real
  // viewport once mounted.
  const [scrollRange, setScrollRange] = useState<{ start: number; end: number }>(() => ({
    start: 0,
    end: Math.min(rows.length, 40),
  }));

  useEffect(() => {
    if (!virtualize) return;
    const grid = scrollRef.current;
    const recompute = () => {
      if (!grid) return;
      const rect = grid.getBoundingClientRect();
      const bodyTopDoc = rect.top + window.scrollY + HEADER_H_PX;
      setScrollRange(
        computeRowWindow({
          scrollY: window.scrollY,
          bodyTopDoc,
          viewportH: window.innerHeight,
          rowCount: rows.length,
        }),
      );
    };
    recompute();
    window.addEventListener('scroll', recompute, { passive: true });
    window.addEventListener('resize', recompute);
    return () => {
      window.removeEventListener('scroll', recompute);
      window.removeEventListener('resize', recompute);
    };
  }, [virtualize, rows.length]);

  /** Scroll the focused cell into view within the page. `block: 'nearest'`
   *  keeps the sticky header from covering the row and avoids jumping when
   *  the row is already visible. */
  const scrollCellIntoView = useCallback((row: number, col: number) => {
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-cell-row="${row}"][data-cell-col="${col}"]`,
    );
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
      if (virtualize) {
        // The target row may not be in the current window yet. Set focus
        // state — the render body unions the window with `focus.row`, so the
        // cell mounts on the next render and the effect below focuses +
        // scrolls it into view. (Avoids manual scroll math.)
        setFocus({ row, col });
        return;
      }
      // Small list: every row is in the DOM — focus synchronously.
      const el = getCellEl(row, col);
      if (!el) return;
      el.focus();
      scrollCellIntoView(row, col);
      setFocus({ row, col });
    },
    [virtualize, getCellEl, scrollCellIntoView],
  );

  // Virtualized focus: once `focus` changes (and the window has been unioned
  // to include it), focus the now-mounted cell and nudge it into view.
  useEffect(() => {
    if (!virtualize || !focus) return;
    const el = getCellEl(focus.row, focus.col);
    if (el) {
      el.focus();
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [virtualize, focus, getCellEl]);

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
          const jump = Math.max(1, Math.floor(pageJumpViewport() / ROW_HEIGHT_PX) - 1);
          focusCell(Math.min(cur.row + jump, lastRow), cur.col);
          return;
        }
        case 'PageUp': {
          e.preventDefault();
          const jump = Math.max(1, Math.floor(pageJumpViewport() / ROW_HEIGHT_PX) - 1);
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
  // Effective render window: the scroll-derived range, widened to always
  // include the focused data row (so keyboard nav can reach it). Small lists
  // (`!virtualize`) render every row with no spacers.
  let startIdx = 0;
  let endIdx = rows.length;
  if (virtualize) {
    startIdx = scrollRange.start;
    endIdx = scrollRange.end;
    if (focus && focus.row >= 1) {
      const fi = focus.row - 1; // data-row index within `rows`
      startIdx = Math.min(startIdx, Math.max(0, fi - 2));
      endIdx = Math.max(endIdx, Math.min(rows.length, fi + 3));
    }
  }
  const visibleRows = rows.slice(startIdx, endIdx);
  const topPad = virtualize ? startIdx * ROW_HEIGHT_PX : 0;
  const bottomPad = virtualize ? Math.max(0, (rows.length - endIdx) * ROW_HEIGHT_PX) : 0;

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
        // IF-01-07 / DA-23 — no inner scroll: the page owns the single
        // native scrollbar. Long-slug rows that exceed the grid width
        // overflow the page horizontally (rare); the responsive tracks
        // keep the common case within the viewport.
        className="rounded-md border bg-card focus:outline-none"
      >
        {/* Header row — sticky just below the app header (h-14) so column
            labels stay in view while the user scrolls the page. */}
        <div
          role="row"
          aria-rowindex={1}
          className={cn(
            HEADER_GRID_CLASSES,
            RESPONSIVE_TRACKS,
            'sticky top-14 z-20 bg-card px-3',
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

        {/* Body — windowed when the list is large (IF-01-07 优化升级); the
            page keeps its single scrollbar via the top/bottom spacer divs
            that reserve the full scroll height. */}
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
                  {/* Tags cell — not a TanStack column (multi-value).
                       Layout (2026-07-25 polish):
                       - LEFT-aligned (`justify-start`) so the eye reads
                         labels first when scanning vertically.
                       - `overflow-hidden` + `min-w-0` clips chips that
                         exceed the 320px lg track; the column itself
                         doesn't grow, no horizontal scroll on the row.
                         Each chip is `shrink-0` so it keeps intrinsic
                         width instead of being squashed by flex shrink;
                         what can't fit gets clipped at the cell edge
                         (with the trailing `+N` indicator showing the
                         hidden count).
                       - `lastSegmentOnly` on every chip drops the
                         `parent/label` path — dense list view shows
                         only the leaf segment + displayName
                         (`foo/bar/baz` → `baz` after name_i18n lookup).
                         Parent hierarchy is implied by color.
                       ROW_HEIGHT_PX=36 still holds because chips are
                       single-line (`flex-nowrap`); the cell does NOT
                       wrap to a 2nd row (which previously bled into
                       the next row). `title` exposes the full set for
                       hover / keyboard users. */}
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
                    className="hidden min-w-0 cursor-pointer items-center justify-start gap-1 overflow-hidden text-ellipsis whitespace-nowrap focus:bg-accent focus:outline-none lg:flex"
                  >
                    {allTags.slice(0, 4).map((t) => (
                      <TagChip
                        key={`${t.dim}:${t.slug}`}
                        dimension={t.dim}
                        slug={t.slug}
                        tagMap={tagMap}
                        locale={locale}
                        showDim={false}
                        // 2026-07-25 polish: leaf-only. The repo-list table
                        // is dense; parent hierarchy is implied by color +
                        // the surrounding context (the parent taxonomy is
                        // shown when the user clicks into the detail page).
                        lastSegmentOnly
                        // `shrink-0` keeps each chip at intrinsic width
                        // (so the cell doesn't squash labels). The container's
                        // overflow-hidden + text-ellipsis + nowrap
                        // handles horizontal clipping — chips that exceed
                        // the 320px column get truncated with `…`.
                        className="shrink-0 whitespace-nowrap"
                      />
                    ))}
                    {allTags.length > 4 && (
                      <span
                        className="shrink-0 self-center rounded-md bg-muted px-1 font-mono text-[10px] text-muted-foreground"
                        title={allTags.slice(4).map((t) => `${t.dim}:${t.slug}`).join(', ')}
                      >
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

/** Page-jump distance for PageUp/PageDown keyboard nav. With single page
 *  scroll (IF-01-07) the grid no longer owns a viewport, so we jump by the
 *  browser viewport height. Guards against SSR where `window` is absent. */
function pageJumpViewport(): number {
  return typeof window === 'undefined' ? 0 : window.innerHeight;
}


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
