'use client';

import Link from 'next/link';
import { GitCompare, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * UC-01-06 — floating "compare" bar. Appears once the user has ticked at
 * least one repo in the list. The "对比" button links to `/compare` with the
 * selected slugs serialised as repeated `?slug=` params; it stays disabled
 * (greyed, with a tooltip) until 2 repos are selected. Selection state itself
 * lives in `RepoExplorer` (sessionStorage-backed) — this is presentation only.
 */
export function CompareBar({
  slugs,
  max,
  onClear,
}: {
  slugs: string[];
  max: number;
  onClear: () => void;
}) {
  if (slugs.length === 0) return null;
  const canCompare = slugs.length >= 2;
  const href = `/compare?${slugs.map((s) => `slug=${encodeURIComponent(s)}`).join('&')}`;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border bg-background/95 px-4 py-2 shadow-lg backdrop-blur">
        <span className="text-sm text-muted-foreground">
          已选 <span className="font-semibold text-foreground tabular-nums">{slugs.length}</span> / {max}
        </span>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent focus:outline-none"
        >
          <X className="h-3 w-3" />
          清空
        </button>
        {canCompare ? (
          <Link
            href={href}
            className="inline-flex items-center gap-1.5 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
          >
            <GitCompare className="h-4 w-4" />
            对比
          </Link>
        ) : (
          <span
            title="至少选择 2 个仓库才能对比"
            className={cn(
              'inline-flex cursor-not-allowed items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium',
              'bg-muted text-muted-foreground opacity-60',
            )}
            aria-disabled="true"
          >
            <GitCompare className="h-4 w-4" />
            对比
          </span>
        )}
      </div>
    </div>
  );
}
