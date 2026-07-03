'use client';

/**
 * Multi-dimensional tag editor.
 *
 * Two regions:
 * 1. **Current tags** — chips the user has applied, grouped by dimension,
 *    each with a × to remove.
 * 2. **Add tags** — every taxonomy tag not already applied, grouped by
 *    dimension, with a search input to filter by slug or name.
 *
 * Saves are debounced (`TAGS_DEBOUNCE_MS`) so rapid add/remove clicks
 * coalesce into one server action call. On success the page is refreshed
 * via `router.refresh()` so any server-derived state catches up.
 *
 * `Tag` is imported as a type only — `lib/taxonomy.ts` pulls in `node:fs`
 * and must not enter the client bundle. The type is erased at build time.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Search } from 'lucide-react';
import { TagChip } from './tag-chip';
import { useDebouncedCallback, TAGS_DEBOUNCE_MS } from '@/lib/debounce';
import { updateRepoTagsAction } from '@/server/actions/repos';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import type { TagBuckets } from '@/lib/frontmatter';
import type { Tag } from '@/lib/taxonomy';
import { friendlyActionError } from '@/lib/friendly-error';

export interface TagEditorProps {
  slug: string;
  initialTags: TagBuckets;
  /** All tags in the taxonomy, grouped per dimension. Pre-fetched server-side. */
  taxonomy: Tag[];
  /** Optional bound action; defaults to `updateRepoTagsAction`. */
  save?: (input: { slug: string; tags: TagBuckets }) => Promise<void>;
}

export function TagEditor({
  slug,
  initialTags,
  taxonomy,
  save,
}: TagEditorProps) {
  const router = useRouter();
  const [tags, setTags] = useState<TagBuckets>(normalizeBuckets(initialTags));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const saveRef = useRef(save);
  saveRef.current = save;

  // Per-invocation sequence number; post-await setters skip themselves if a
  // newer save has started. Combined with the unmount ref below this also
  // handles "save resolves after the editor has torn down".
  const seqRef = useRef(0);
  const cancelledRef = useRef(false);
  useEffect(() => {
    // Reset on every (re)mount — see note in note-editor.tsx. Without this,
    // StrictMode's mount→unmount→mount leaves cancelledRef stuck at true and
    // every post-await setter in runSave bails out.
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const runSave = useCallback(
    async (next: TagBuckets) => {
      const my = ++seqRef.current;
      setSaving(true);
      setError(null);
      try {
        if (saveRef.current) {
          await saveRef.current({ slug, tags: next });
        } else {
          await updateRepoTagsAction({ slug, tags: next });
        }
        if (cancelledRef.current || my !== seqRef.current) return;
        router.refresh();
      } catch (e) {
        if (cancelledRef.current || my !== seqRef.current) return;
        // Translate raw Server Action throws (e.g. "Repo not found: …") into
        // a Chinese message so the user doesn't see English stack-trace text.
        setError(friendlyActionError(e));
      } finally {
        if (cancelledRef.current || my !== seqRef.current) return;
        setSaving(false);
      }
    },
    [router, slug],
  );

  const debouncedSave = useDebouncedCallback(runSave, TAGS_DEBOUNCE_MS);

  const removeTag = useCallback(
    (dim: Dimension, tagSlug: string) => {
      setTags((prev) => {
        const next: TagBuckets = {
          ...prev,
          [dim]: (prev[dim] ?? []).filter((s) => s !== tagSlug),
        };
        debouncedSave(next);
        return next;
      });
    },
    [debouncedSave],
  );

  const addTag = useCallback(
    (dim: Dimension, tagSlug: string) => {
      setTags((prev) => {
        const current = prev[dim] ?? [];
        if (current.includes(tagSlug)) return prev;
        const next: TagBuckets = { ...prev, [dim]: [...current, tagSlug] };
        debouncedSave(next);
        return next;
      });
    },
    [debouncedSave],
  );

  const taxonomyByDim = useMemo(() => {
    const byDim: Record<Dimension, Tag[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain-app': [],
    };
    for (const t of taxonomy) byDim[t.dimension].push(t);
    return byDim;
  }, [taxonomy]);

  const q = query.trim().toLowerCase();
  const addableByDim = useMemo(() => {
    const out: Record<Dimension, Tag[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain-app': [],
    };
    for (const dim of ALL_DIMS) {
      for (const t of taxonomyByDim[dim]) {
        if ((tags[dim] ?? []).includes(t.slug)) continue;
        if (q && !t.slug.includes(q) && !t.name.toLowerCase().includes(q)) continue;
        out[dim].push(t);
      }
    }
    return out;
  }, [tags, taxonomyByDim, q]);

  const hasAnyCurrent = ALL_DIMS.some((d) => (tags[d] ?? []).length > 0);
  const hasAnyAddable = ALL_DIMS.some((d) => addableByDim[d].length > 0);

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Tags</h2>
        {saving && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-3 w-3 animate-spin" />
            Saving…
          </span>
        )}
      </div>

      {!hasAnyCurrent ? (
        <p className="mt-2 text-sm text-muted-foreground">No tags yet. Pick from the list below.</p>
      ) : (
        <div className="mt-3 space-y-3">
          {ALL_DIMS.map((dim) => {
            const slugs = tags[dim] ?? [];
            if (slugs.length === 0) return null;
            return (
              <div key={dim}>
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {dim}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {slugs.map((s) => (
                    <TagChip
                      key={`${dim}:${s}`}
                      dimension={dim}
                      slug={s}
                      size="md"
                      href={`/tags/${dim}/${s}`}
                      onRemove={() => removeTag(dim, s)}
                      removeLabel={`Remove ${s} tag from this repo`}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add section */}
      <div className="mt-5 border-t pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Add tags
        </h3>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter addable tags…"
            className="w-full rounded-md border border-input bg-background pl-7 pr-2.5 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none"
            aria-label="Filter addable tags"
          />
        </div>

        {!hasAnyAddable ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {q
              ? 'No addable tags match your search.'
              : 'Every taxonomy tag is already applied to this repo.'}
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {ALL_DIMS.map((dim) => {
              const list = addableByDim[dim];
              if (list.length === 0) return null;
              return (
                <div key={dim}>
                  <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {dim}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((t) => (
                      <button
                        key={`add-${dim}:${t.slug}`}
                        type="button"
                        aria-pressed={false}
                        aria-label={`Add ${t.slug} tag to this repo`}
                        title={t.name + (t.description ? ` — ${t.description}` : '')}
                        onClick={() => addTag(dim, t.slug)}
                        className="rounded-md px-2 py-0.5 text-xs transition-all opacity-60 hover:opacity-100 focus:outline-none focus-visible:opacity-100"
                        style={{
                          background: `hsl(var(--tag-${dim}) / 0.15)`,
                          color: `hsl(var(--tag-${dim}))`,
                        }}
                      >
                        <span className="opacity-70">{dim}:</span>
                        <code className="ml-0.5 font-mono">{t.slug}</code>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          Failed to save tags: {error}
        </div>
      )}
    </section>
  );
}

/**
 * Coalesce a possibly-incomplete `TagBuckets` (older MD files predate some
 * dimensions) to a complete one. The server-side `RepoFrontmatterSchema`
 * already provides defaults, but doing this client-side too means an old
 * snapshot doesn't render with `undefined` slugs.
 */
function normalizeBuckets(t: TagBuckets): TagBuckets {
  return {
    shape: t.shape ?? [],
    modality: t.modality ?? [],
    task: t.task ?? [],
    'domain-app': t['domain-app'] ?? [],
  };
}