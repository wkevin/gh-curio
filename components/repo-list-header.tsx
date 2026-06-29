import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { SortBy, SortOrder } from '@/lib/repo-filter';

interface RepoListHeaderProps {
  current: SortBy;
  order: SortOrder;
  buildHref: (by: SortBy) => string;
}

/**
 * IMPORTANT: this grid template must stay in sync with the list variant in
 * `components/repo-card.tsx`. The number of tracks at each breakpoint must
 * match the number of visible cells in the data row, otherwise columns drift.
 */
const GRID_CLASSES = cn(
  'grid items-center gap-x-3 border-b border-border/60 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground',
  // mobile: title + fetched date
  'grid-cols-[minmax(0,1fr)_5rem]',
  // sm: + stars
  'sm:grid-cols-[minmax(0,1fr)_4rem_5rem]',
  // md: + forks, language
  'md:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem_5rem]',
  // lg: + size, license, tags (8 columns total)
  'lg:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem_5rem_5rem_5rem_minmax(0,200px)_5rem]',
);

/**
 * Clickable header row for the list view. Each column header triggers a sort
 * via the URL `?sort=field:order` query param. Clicking the active column
 * toggles direction; clicking a new column uses the field's default order.
 */
export function RepoListHeader({ current, order, buildHref }: RepoListHeaderProps) {
  return (
    <div className={GRID_CLASSES} role="row">
      <HeaderCell field="name" label="Name" current={current} order={order} buildHref={buildHref} align="start" />
      <HeaderCell field="stars" label="Stars" current={current} order={order} buildHref={buildHref} align="end" visibility="hidden sm:inline-flex" />
      <HeaderCell field="forks" label="Forks" current={current} order={order} buildHref={buildHref} align="end" visibility="hidden md:inline-flex" />
      <HeaderCell field="language" label="Language" current={current} order={order} buildHref={buildHref} align="start" visibility="hidden md:inline-flex" />
      <HeaderCell field="size" label="Size" current={current} order={order} buildHref={buildHref} align="end" visibility="hidden lg:inline-flex" />
      <HeaderCell field="license" label="License" current={current} order={order} buildHref={buildHref} align="start" visibility="hidden lg:inline-flex" />
      {/* Tags is not sortable (multi-value field) — render a non-interactive label. */}
      <div className="hidden justify-end lg:flex opacity-60">Tags</div>
      <HeaderCell field="createdAt" label="Created" current={current} order={order} buildHref={buildHref} align="end" />
    </div>
  );
}

interface HeaderCellProps {
  field: SortBy;
  label: string;
  current: SortBy;
  order: SortOrder;
  buildHref: (by: SortBy) => string;
  align: 'start' | 'end';
  /** Tailwind classes controlling when the cell is visible (e.g. `hidden md:inline-flex`). */
  visibility?: string;
}

function HeaderCell({ field, label, current, order, buildHref, align, visibility = 'inline-flex' }: HeaderCellProps) {
  const isActive = current === field;
  // Active: show direction arrow. Inactive: show neutral indicator on hover.
  const arrow = isActive ? (order === 'desc' ? '↓' : '↑') : '↕';
  const ariaSort = isActive ? (order === 'desc' ? 'descending' : 'ascending') : 'none';
  return (
    <Link
      href={buildHref(field)}
      role="columnheader"
      aria-sort={ariaSort}
      title={`Sort by ${label}${isActive ? ` (${order === 'desc' ? 'descending' : 'ascending'})` : ''}`}
      className={cn(
        visibility,
        align === 'end' ? 'justify-end' : 'justify-start',
        'items-center gap-1 whitespace-nowrap transition-colors hover:text-foreground',
        isActive && 'text-foreground',
      )}
    >
      <span>{label}</span>
      <span
        aria-hidden
        className={cn(
          'inline-block min-w-[0.75rem] text-center transition-opacity',
          isActive ? 'opacity-100' : 'opacity-30',
        )}
      >
        {arrow}
      </span>
    </Link>
  );
}
