'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState, useTransition } from 'react';
import { X } from 'lucide-react';
import { TagChip } from './tag-chip';
import { type Selection, parseSelection, serializeSelection } from '@/lib/repo-filter';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import { cn } from '@/lib/utils';

interface TagDefinition {
  slug: string;
  dimension: Dimension;
  name: string;
}

interface TagFilterBarProps {
  tags: TagDefinition[];
  selection: Selection;
  totalCount: number;
  filteredCount: number;
}

/**
 * URL-synced tag filter. Click a tag to add/remove it from the URL `?tag=...`
 * query params. Multi-dimensional: selections within a dim are OR, across dims
 * are AND. See `lib/repo-filter.ts` for the full semantics.
 */
export function TagFilterBar({ tags, selection, totalCount, filteredCount }: TagFilterBarProps) {
  const router = useRouter();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useState('');

  const updateUrl = useCallback(
    (next: Selection) => {
      const sp = new URLSearchParams(params.toString());
      sp.delete('tag');
      for (const t of serializeSelection(next)) sp.append('tag', t);
      const qs = sp.toString();
      startTransition(() => {
        router.replace(qs ? `/?${qs}` : '/', { scroll: false });
      });
    },
    [params, router],
  );

  const toggle = useCallback(
    (dim: Dimension, slug: string) => {
      const current = selection[dim] ?? [];
      const next: Selection = { ...selection };
      if (current.includes(slug)) {
        const filtered = current.filter((s) => s !== slug);
        if (filtered.length === 0) delete next[dim];
        else next[dim] = filtered;
      } else {
        next[dim] = [...current, slug];
      }
      updateUrl(next);
    },
    [selection, updateUrl],
  );

  const clear = useCallback(() => updateUrl({}), [updateUrl]);

  // Group tags by dimension for the UI
  const grouped = useMemo(() => {
    const byDim: Record<Dimension, TagDefinition[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain-app': [],
    };
    const q = query.toLowerCase();
    for (const t of tags) {
      if (q && !t.slug.includes(q) && !t.name.toLowerCase().includes(q)) continue;
      byDim[t.dimension].push(t);
    }
    return byDim;
  }, [tags, query]);

  const hasActiveFilter = Object.values(selection).some((arr) => arr && arr.length > 0);

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3" aria-label="Tag filters">
      {/* Search input — full width of the sidebar */}
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Filter tags…"
        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
      />

      {/* Result count + Clear all */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {filteredCount === totalCount
            ? `${totalCount} ${totalCount === 1 ? 'repo' : 'repos'}`
            : `${filteredCount} of ${totalCount}`}
        </span>
        {hasActiveFilter && (
          <button
            type="button"
            onClick={clear}
            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent"
          >
            <X className="h-3 w-3" />
            Clear all
          </button>
        )}
      </div>

      {/* Dimension sections — vertical stack, each dim gets its own block */}
      <div className={cn('space-y-2.5', isPending && 'opacity-60 transition-opacity')}>
        {ALL_DIMS.map((dim) => {
          const list = grouped[dim];
          if (list.length === 0) return null;
          return (
            <div key={dim} className="space-y-1.5">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {dim}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {list.map((t) => {
                  const active = (selection[dim] ?? []).includes(t.slug);
                  return (
                    <button
                      key={`${t.dimension}:${t.slug}`}
                      type="button"
                      onClick={() => toggle(t.dimension, t.slug)}
                      className={cn(
                        'rounded-md px-2 py-0.5 text-xs transition-all',
                        active
                          ? 'ring-2 ring-foreground/30 ring-offset-1 ring-offset-background'
                          : 'opacity-60 hover:opacity-100',
                      )}
                      style={{
                        background: `hsl(var(--tag-${t.dimension}) / 0.15)`,
                        color: `hsl(var(--tag-${t.dimension}))`,
                      }}
                      title={t.name}
                    >
                      {t.slug}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Active filter chips with × */}
      {hasActiveFilter && (
        <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
          <span className="text-xs text-muted-foreground">Active:</span>
          {Object.entries(selection).flatMap(([dim, slugs]) =>
            (slugs ?? []).map((slug) => (
              <TagChip
                key={`active-${dim}-${slug}`}
                dimension={dim as Dimension}
                slug={slug}
                onRemove={() => toggle(dim as Dimension, slug)}
              />
            )),
          )}
        </div>
      )}
    </div>
  );
}
