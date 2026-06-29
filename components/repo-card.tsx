import Link from 'next/link';
import { Star, GitFork, HardDrive, Scale, Calendar } from 'lucide-react';
import { TagChip } from './tag-chip';
import { cn } from '@/lib/utils';
import type { RepoSummary } from '@/lib/repo-store';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';

/**
 * Repo row for the home page. Two visual variants:
 *  - `card` (default): rounded card with description, tag chips, footer.
 *  - `list`: dense single-row layout (title + stats + tags + time), no description.
 *
 * Both variants wrap the whole item in a `<Link>` so the entire surface is
 * clickable. The list variant is for users who already know what they have and
 * want minimal vertical real estate.
 */
export function RepoCard({
  repo,
  className,
  variant = 'card',
}: {
  repo: RepoSummary;
  className?: string;
  variant?: 'card' | 'list';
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
          'group flex items-center gap-3 rounded-md border bg-card px-3 py-2 transition-colors',
          'hover:border-foreground/20 hover:bg-accent/40',
          className,
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate font-mono text-sm font-semibold">{repo.title}</span>
            {owner && (
              <span className="shrink-0 truncate font-mono text-xs text-muted-foreground">
                {owner}
              </span>
            )}
            {repo.needsReview && (
              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                review
              </span>
            )}
            {repo.reviewStatus !== 'new' && (
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] capitalize text-muted-foreground">
                {repo.reviewStatus}
              </span>
            )}
          </div>
        </div>

        <div className="hidden flex-wrap items-center gap-1.5 text-xs text-muted-foreground sm:flex">
          <Stat icon={<Star className="h-3 w-3" />} value={formatCount(repo.stars)} />
          <Stat icon={<GitFork className="h-3 w-3" />} value={formatCount(repo.forks ?? 0)} />
          {repo.language && <span className="rounded bg-muted/60 px-1.5 py-0.5">{repo.language}</span>}
          {repo.sizeKB != null && repo.sizeKB > 0 && (
            <Stat icon={<HardDrive className="h-3 w-3" />} value={`${(repo.sizeKB / 1024).toFixed(1)} MB`} />
          )}
          {repo.license && <Stat icon={<Scale className="h-3 w-3" />} value={repo.license.toUpperCase()} />}
        </div>

        <div className="hidden flex-wrap gap-1 lg:flex">
          {allTags.slice(0, 3).map((t) => (
            <TagChip key={`${t.dim}:${t.slug}`} dimension={t.dim} slug={t.slug} />
          ))}
          {allTags.length > 3 && (
            <span className="text-[10px] text-muted-foreground">+{allTags.length - 3}</span>
          )}
        </div>

        <span
          className="hidden shrink-0 text-xs text-muted-foreground md:inline"
          title={`Created ${repo.createdAt ? new Date(repo.createdAt).toLocaleDateString() : 'unknown'} · Fetched ${repo.fetchedAt ? new Date(repo.fetchedAt).toLocaleString() : 'unknown'}`}
        >
          {repo.createdAt ? `Created ${formatDate(repo.createdAt)}` : ''}
          {repo.createdAt && repo.fetchedAt ? ' · ' : ''}
          {repo.fetchedAt ? `fetched ${formatDate(repo.fetchedAt)}` : ''}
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
              {repo.title}
            </h3>
            {owner && (
              <span className="shrink-0 truncate font-mono text-xs text-muted-foreground">
                {owner}
              </span>
            )}
          </div>
          {repo.description && (
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{repo.description}</p>
          )}
        </div>
        {repo.needsReview && (
          <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
            review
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
            <TagChip key={`${t.dim}:${t.slug}`} dimension={t.dim} slug={t.slug} />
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
              title={`Created ${formatDate(repo.createdAt)}`}
            >
              <Calendar className="h-3 w-3" />
              created {formatDate(repo.createdAt)}
            </span>
          )}
          {repo.fetchedAt && (
            <span title={`Fetched ${formatDate(repo.fetchedAt)}`}>
              fetched {formatDate(repo.fetchedAt)}
            </span>
          )}
        </span>
      </div>
    </Link>
  );
}

function Stat({ icon, value }: { icon?: React.ReactNode; value: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5">
      {icon}
      {value}
    </span>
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