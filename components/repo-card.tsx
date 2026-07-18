import Link from 'next/link';
import { Star, GitFork, HardDrive, Scale, Calendar, AlertCircle } from 'lucide-react';
import { TagChip } from './tag-chip';
import { Highlight } from './highlight';
import { cn } from '@/lib/utils';
import type { RepoSummary } from '@/lib/repo-store';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import type { ClientTag as Tag } from '@/lib/taxonomy-schema';

/**
 * Repo row for the home page. Two visual variants:
 *  - `card` (default): rounded card with description, tag chips, footer.
 *  - `list`: dense single-row table-like layout with aligned columns
 *    (title, stars, forks, language, size, license, tags, fetched date).
 *    Numeric columns are right-aligned with `tabular-nums`. Rows are
 *    separated by a `border-b` (no card chrome); the parent uses `divide-y`
 *    to draw a single underline between rows.
 *
 * Both variants wrap the whole item in a `<Link>` so the entire surface is
 * clickable. The list variant is for users who already know what they have and
 * want minimal vertical real estate.
 */
export function RepoCard({
  repo,
  className,
  variant = 'card',
  highlightTerms,
  tagMap,
  locale,
}: {
  repo: RepoSummary;
  className?: string;
  variant?: 'card' | 'list';
  /** Optional list of query terms that hit the search index for this
   *  repo. When provided, the title and (card variant only) description
   *  wrap matches in a `<mark>` to show the user what they hit. */
  highlightTerms?: readonly string[];
  /** UC-13-01 (upgrade 2026-07-16) — shared `(dim,slug) → { slug,
   *  name_i18n, parent }` lookup. The card / table have no per-chip
   *  `tag` prop, so this map is the chip's only source of
   *  displayName + parent metadata. Built once on the server from
   *  `taxonomy.tags` (see `app/page.tsx`). */
  tagMap?: Record<string, Pick<Tag, 'slug' | 'name_i18n'>>;
  /** UC-07-06 — locale forwarded to the inner TagChips so their displayName
   *  re-renders immediately on locale toggle. Defaults to `'zh'` so
   *  server-side renders stay correct. */
  locale?: string;
}) {
  const allTags: { dim: Dimension; slug: string }[] = [];
  for (const dim of ALL_DIMS) {
    for (const slug of repo.tags[dim] ?? []) allTags.push({ dim, slug });
  }

  if (variant === 'list') {
    const owner = repo.slug.split('/')[0] ?? '';
    return (
      <Link
        href={`/repos/${repo.slug}`}
        className={cn(
          // Grid layout — number of tracks matches the number of visible cells
          // at each breakpoint, so auto-placement pins each cell to its column.
          'grid items-center gap-x-3 py-1.5 text-sm transition-colors hover:bg-accent/30',
          // mobile: title + created date
          'grid-cols-[minmax(0,1fr)_5rem]',
          // sm: + stars
          'sm:grid-cols-[minmax(0,1fr)_4rem_5rem]',
          // md: + forks
          'md:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem]',
          // lg: + license + tags (6 columns total; language/size dropped
          // to keep the row lean — card variant still shows them). The
          // tags track is 320px so 3 chips at typical slugs fit fully
          // visible; long-slug overflows scroll via the surrounding
          // `overflow-auto` parent instead of clipping.
          'lg:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem_minmax(0,320px)_5rem]',
          className,
        )}
      >
        {/* 1. Title (always visible) */}
        <div className="flex min-w-0 items-center gap-2">
          {repo.needsReview && (
            <AlertCircle
              className="h-3.5 w-3.5 shrink-0 text-amber-500"
              aria-label="需要复核"
            />
          )}
          <span className="min-w-0 flex-1 truncate font-mono text-sm font-semibold">
            {repo.title}
          </span>
          {owner && (
            <span className="hidden shrink-0 truncate font-mono text-xs text-muted-foreground md:inline">
              {owner}
            </span>
          )}
        </div>

        {/* 2. Stars (sm+) */}
        <span className="hidden whitespace-nowrap text-xs tabular-nums text-muted-foreground sm:inline-flex sm:items-center sm:justify-end sm:gap-1">
          <Star className="h-3 w-3" />
          {formatCount(repo.stars)}
        </span>

        {/* 3. Forks (md+) */}
        <span className="hidden whitespace-nowrap text-xs tabular-nums text-muted-foreground md:inline-flex md:items-center md:justify-end md:gap-1">
          <GitFork className="h-3 w-3" />
          {formatCount(repo.forks ?? 0)}
        </span>

        {/* 4. License (lg+) */}
        <span className="hidden truncate text-xs uppercase text-muted-foreground lg:inline-block">
          {repo.license ?? '—'}
        </span>

        {/* 5. Tags (lg+) — right-aligned to line up with numeric columns.
              `showDim={false}` because the chip color already conveys
              dimension; the `dim:` prefix doubled each chip's text width
              and made labels collide.
              `whitespace-nowrap` keeps chips on a single line —
              `flex-wrap` was the cause of the visual "overlap" symptom
              (chips stacked on top of the next row's row). The 320px
              lg track holds 3 chips at typical slugs without clipping;
              pathological long-slug overflows rely on the parent
              `overflow-auto` scroll. `title` exposes the full set on hover. */}
        <div
          title={allTags.map((t) => `${t.dim}:${t.slug}`).join(', ')}
          className="hidden items-center justify-end gap-1 whitespace-nowrap lg:flex"
        >
          {allTags.slice(0, 4).map((t) => (
            <TagChip
              key={`${t.dim}:${t.slug}`}
              dimension={t.dim}
              slug={t.slug}
              showDim={false}
              tagMap={tagMap}
              locale={locale}
              className="shrink-0 whitespace-nowrap"
            />
          ))}
          {allTags.length > 4 && (
            <span className="shrink-0 self-center text-[10px] text-muted-foreground">
              +{allTags.length - 4}
            </span>
          )}
        </div>

        {/* 6. Created date (always visible) — right-aligned */}
        <span
          className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground"
          title={
            repo.fetchedAt
              ? `创建 ${formatDate(repo.createdAt)} · 抓取 ${formatDate(repo.fetchedAt)}`
              : `创建 ${repo.createdAt ? formatDate(repo.createdAt) : '未知'}`
          }
        >
          {repo.createdAt ? formatDate(repo.createdAt) : '—'}
        </span>
      </Link>
    );
  }

  // card variant
  const visibleTags = allTags.slice(0, 8);
  const hiddenCount = allTags.length - visibleTags.length;
  const owner = repo.slug.split('/')[0] ?? '';

  return (
    <Link
      href={`/repos/${repo.slug}`}
      className={cn(
        'group block rounded-xl border bg-card p-5 transition-all',
        'hover:border-foreground/20 hover:shadow-md hover:-translate-y-0.5',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <h3 className="truncate font-mono text-base font-semibold text-foreground group-hover:text-foreground">
              <Highlight text={repo.title} terms={highlightTerms} />
            </h3>
            {owner && (
              <span className="shrink-0 truncate font-mono text-xs text-muted-foreground">
                {owner}
              </span>
            )}
          </div>
          {repo.description && (
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
              <Highlight text={repo.description} terms={highlightTerms} />
            </p>
          )}
        </div>
        {repo.needsReview && (
          <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
            复核
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5">
          <Star className="h-3 w-3" />
          {formatCount(repo.stars)}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5">
          <GitFork className="h-3 w-3" />
          {formatCount(repo.forks ?? 0)}
        </span>
        {repo.language && (
          <span className="rounded-md bg-muted/60 px-2 py-0.5">{repo.language}</span>
        )}
        {repo.sizeKB != null && repo.sizeKB > 0 && (
          <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5">
            <HardDrive className="h-3 w-3" />
            {(repo.sizeKB / 1024).toFixed(1)} MB
          </span>
        )}
        {repo.license && (
          <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5 uppercase">
            <Scale className="h-3 w-3" />
            {repo.license}
          </span>
        )}
      </div>

      {visibleTags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {visibleTags.map((t) => (
            <TagChip
              key={`${t.dim}:${t.slug}`}
              dimension={t.dim}
              slug={t.slug}
              tagMap={tagMap}
              locale={locale}
            />
          ))}
          {hiddenCount > 0 && (
            <span className="rounded-md bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground">
              +{hiddenCount}
            </span>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="capitalize">
          {repo.reviewStatus}
          {repo.priority !== 'P2' && (
            <>
              {' · '}
              <span
                className={cn(
                  'font-medium',
                  repo.priority === 'P0' && 'text-red-600 dark:text-red-400',
                  repo.priority === 'P1' && 'text-amber-600 dark:text-amber-400',
                )}
              >
                {repo.priority}
              </span>
            </>
          )}
        </span>
        <span className="flex items-center gap-2">
          {repo.createdAt && (
            <span
              className="inline-flex items-center gap-1"
              title={`创建于 ${formatDate(repo.createdAt)}`}
            >
              <Calendar className="h-3 w-3" />
              创建 {formatDate(repo.createdAt)}
            </span>
          )}
          {repo.fetchedAt && (
            <span title={`抓取于 ${formatDate(repo.fetchedAt)}`}>
              抓取 {formatDate(repo.fetchedAt)}
            </span>
          )}
        </span>
      </div>
    </Link>
  );
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toString();
}

/**
 * Format an ISO timestamp as `YYYY-MM-DD` (local time). The time component
 * is intentionally dropped — only the date matters for a knowledge base.
 *
 * Returns `''` for empty / invalid input so the caller can decide whether
 * to omit the field entirely.
 */
function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}