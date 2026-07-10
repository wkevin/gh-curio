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
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, Loader2, Search, Sparkles } from 'lucide-react';
import { TagChip } from './tag-chip';
import { useDebouncedCallback, TAGS_DEBOUNCE_MS } from '@/lib/debounce';
import { updateRepoTagsAction } from '@/server/actions/repos';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import type { TagBuckets } from '@/lib/frontmatter';
import type { ClientTag as Tag } from '@/lib/taxonomy-schema';
import { displayName as displayTagName } from '@/lib/taxonomy-schema';
import { friendlyActionError } from '@/lib/friendly-error';

/**
 * M14-T1 — the shape the detail page already uses for `doc.llmSuggestedTags`
 * (kept loose to avoid leaking server-only types into this client component).
 */
export interface LlmSuggestion {
  slug: string;
  dimension: string;
  confidence: number;
  rationale?: string;
}

export interface TagEditorProps {
  slug: string;
  initialTags: TagBuckets;
  /** All tags in the taxonomy, grouped per dimension. Pre-fetched server-side. */
  taxonomy: Tag[];
  /** Optional bound action; defaults to `updateRepoTagsAction`. */
  save?: (input: { slug: string; tags: TagBuckets }) => Promise<void>;
  /**
   * M13-T1 — render in read-only mode. When true, the "add tag" form is
   * hidden and each current chip loses its × remove button. The taxonomy
   * snapshot is still shown so the user can browse what tags exist, but
   * the server action `updateRepoTagsAction` becomes a no-op-with-no-UI:
   * the only way to write to disk is to bypass the server component, which
   * the action itself rejects via `requirePermission` (defence in depth).
   */
  readOnly?: boolean;
  /**
   * M14-T1 — AI-suggested tags from the latest `llmSuggestedTags` frontmatter.
   * When non-empty, the editor shows a collapsible "AI 建议" bar above the
   * current tags. Each suggested chip has a dashed border + Sparkles icon;
   * clicking it applies the tag (which moves it from "suggested" to "applied"
   * via the normal `addTag` flow).
   */
  initialLlmSuggestedTags?: LlmSuggestion[];
}

export function TagEditor({
  slug,
  initialTags,
  taxonomy,
  save,
  readOnly = false,
  initialLlmSuggestedTags = [],
}: TagEditorProps) {
  const router = useRouter();
  const [tags, setTags] = useState<TagBuckets>(normalizeBuckets(initialTags));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // M14-T1 — collapsible AI-suggested bar. Default open when there are
  // suggestions so the user sees them on first visit; collapse if they
  // explicitly close it.
  const [aiBarOpen, setAiBarOpen] = useState(
    initialLlmSuggestedTags.length > 0,
  );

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
        if (
          q &&
          !t.slug.includes(q) &&
          !displayTagName(t, 'zh').toLowerCase().includes(q) &&
          !displayTagName(t, 'en').toLowerCase().includes(q)
        )
          continue;
        out[dim].push(t);
      }
    }
    return out;
  }, [tags, taxonomyByDim, q]);

  const hasAnyCurrent = ALL_DIMS.some((d) => (tags[d] ?? []).length > 0);
  const hasAnyAddable = ALL_DIMS.some((d) => addableByDim[d].length > 0);

  // M14-T1 — hide AI suggestions that the user has already applied. We
  // compare against the live `tags` state (which updates as soon as the
  // debounced save kicks off), so the suggested chip "disappears" the moment
  // it's clicked. After `router.refresh()` lands with the new frontmatter,
  // `initialLlmSuggestedTags` will already reflect the change.
  const remainingSuggestions = useMemo(() => {
    return initialLlmSuggestedTags.filter((s) => {
      const applied = tags[s.dimension as Dimension] ?? [];
      return !applied.includes(s.slug);
    });
  }, [initialLlmSuggestedTags, tags]);
  const hasAnySuggestion = remainingSuggestions.length > 0;

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">标签</h2>
        {saving && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-3 w-3 animate-spin" />
            正在保存…
          </span>
        )}
      </div>

      {/* M14-T1 — AI 建议 bar. Hidden entirely in readOnly mode (admins may
          want to browse but not edit; suggestions carry no authority). */}
      {!readOnly && hasAnySuggestion && (
        <div className="mt-3 rounded-md border border-dashed bg-muted/30 px-3 py-2">
          <button
            type="button"
            onClick={() => setAiBarOpen((v) => !v)}
            aria-expanded={aiBarOpen}
            className="inline-flex w-full items-center justify-between gap-2 text-left text-xs font-medium focus:outline-none"
          >
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-violet-500" aria-hidden="true" />
              AI 建议（{remainingSuggestions.length}）
            </span>
            {aiBarOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            )}
          </button>
          {aiBarOpen && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {remainingSuggestions.map((s) => (
                <Tooltip
                  key={`sug-${s.dimension}:${s.slug}`}
                  content={
                    s.rationale
                      ? `${s.rationale}（置信度 ${(s.confidence * 100).toFixed(0)}%）`
                      : `置信度 ${(s.confidence * 100).toFixed(0)}%`
                  }
                >
                  <button
                    type="button"
                    onClick={() => addTag(s.dimension as Dimension, s.slug)}
                    aria-label={`应用 AI 建议的 ${s.dimension}:${s.slug} 标签`}
                    data-llm-suggested="true"
                    data-llm-rationale={s.rationale ?? ''}
                    data-llm-confidence={String(s.confidence)}
                    className="inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-xs font-medium transition-all hover:opacity-80 focus:outline-none"
                    style={{
                      background: `hsl(var(--tag-${s.dimension}) / 0.10)`,
                      color: `hsl(var(--tag-${s.dimension}-fg))`,
                    }}
                  >
                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="opacity-70">{s.dimension}:</span>
                    <code className="font-mono">{s.slug}</code>
                  </button>
                </Tooltip>
              ))}
            </div>
          )}
        </div>
      )}

      {!hasAnyCurrent ? (
        <p className="mt-2 text-sm text-muted-foreground">还没有 tag，从下方列表里选一些吧。</p>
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
                  {slugs.map((s) => {
                    const t = taxonomy.find((x) => x.dimension === dim && x.slug === s);
                    return (
                      <TagChip
                        key={`${dim}:${s}`}
                        dimension={dim}
                        slug={s}
                        tag={t}
                        size="md"
                        href={`/tags/${dim}/${s}`}
                        onRemove={readOnly ? undefined : () => removeTag(dim, s)}
                        removeLabel={`从该仓库移除 ${s} 标签`}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add section */}
      {!readOnly && (
      <div className="mt-5 border-t pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          添加 tag
        </h3>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选可添加的 tag…"
            className="w-full rounded-md border border-input bg-background pl-7 pr-2.5 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none"
            aria-label="筛选可添加的 tag"
          />
        </div>

        {!hasAnyAddable ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {q
              ? '没有可添加的 tag 匹配你的搜索。'
              : '该仓库已应用了词表里的所有 tag。'}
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
                        aria-label={`为该仓库添加 ${t.slug} 标签`}
                        title={
                          displayTagName(t, 'zh') +
                          (t.description ? ` — ${t.description}` : '')
                        }
                        onClick={() => addTag(dim, t.slug)}
                        className="rounded-md px-2 py-0.5 text-xs transition-all focus:outline-none focus-visible:opacity-100"
                        style={{
                          background: `hsl(var(--tag-${dim}) / 0.15)`,
                          color: `hsl(var(--tag-${dim}-fg))`,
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
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          保存 tag 失败：{error}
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

/**
 * M14-T1 — minimal hand-rolled hover tooltip (no @radix-ui/react-tooltip
 * dependency). Shows on pointer enter after a 300ms delay, hides on leave.
 * Pure presentational: the trigger stays focusable for keyboard users,
 * though we don't yet wire `Esc` to dismiss — acceptable for an
 * informational tooltip that doesn't trap focus.
 */
function Tooltip({ content, children }: { content: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setOpen(true), 300);
  };
  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setOpen(false);
  };
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          className="pointer-events-none absolute left-1/2 top-full z-50 mt-1 w-max max-w-xs -translate-x-1/2 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
        >
          {content}
        </span>
      )}
    </span>
  );
}