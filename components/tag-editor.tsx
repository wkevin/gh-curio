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
import { ChevronDown, ChevronRight, Loader2, Search, Sparkles } from 'lucide-react';
import { TagChip } from './tag-chip';
import { HoverCard } from './hover-card';
import { ReSuggestButton } from './re-suggest-button';
import { useDebouncedCallback, TAGS_DEBOUNCE_MS } from '@/lib/debounce';
import { updateRepoTagsAction } from '@/server/actions/repos';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import type { TagBuckets } from '@/lib/frontmatter';
import type { ClientTag as Tag } from '@/lib/taxonomy-schema';
import { compareByParentPath } from '@/lib/taxonomy-schema';
import { displayName as displayTagName } from '@/lib/taxonomy-schema';
import type { DependencyRule } from '@/lib/tag-dependencies-core';
import { useTagDependencies } from './hooks/use-tag-dependencies';
import { friendlyActionError } from '@/lib/friendly-error';
import { useLocale } from '@/lib/i18n/locale-client';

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
  /**
   * UC-10-02 — tag-dimension dependency rules from `taxonomy.yml`. When a
   * rule hides a dimension for the current `shape`, that dimension's add-tag
   * group renders as a grayed placeholder (with a tooltip) instead of a list
   * of addable chips: the user isn't forced to configure a dimension the
   * current shape doesn't need. Default `[]` → no rules → all dims editable
   * (v1 backward compatible). Existing violating tags stay visible under
   * "current tags" regardless (soft rule).
   */
  dependencies?: DependencyRule[];
}

export function TagEditor({
  slug,
  initialTags,
  taxonomy,
  save,
  readOnly = false,
  initialLlmSuggestedTags = [],
  dependencies = [],
}: TagEditorProps) {
  const router = useRouter();
  // UC-07-06 — read the live locale so TagChips re-render immediately on
  // toggle. Server components still pass their own server-resolved locale
  // for the first paint.
  const { locale } = useLocale();
  const [tags, setTags] = useState<TagBuckets>(normalizeBuckets(initialTags));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // M14-T1 — "添加 tag" panel collapsed by default to keep the detail page
  // quiet. The user opts in to see candidates, search, and the re-suggest
  // button. Once opened, the panel stays open for the lifetime of this
  // component mount (we don't persist the preference — too granular to be
  // worth the storage cost).
  const [addPanelOpen, setAddPanelOpen] = useState(false);

  const saveRef = useRef(save);
  saveRef.current = save;

  // UC-13-01 (upgrade 2026-07-16) — `tagByKey` resolves a child's parent
  // slug to the parent's full Tag so the candidate add buttons can render
  // `生成/代码生成` instead of `generation/code-generation`. The tag list
  // is small (~50 closed vocabulary), so a plain Map beats re-scanning
  // the array on every render.
  const tagByKey = useMemo(
    () => new Map<string, Tag>(taxonomy.map((t) => [`${t.dimension}:${t.slug}`, t])),
    [taxonomy],
  );
  // UC-13-01 (upgrade 2026-07-16) — full per-tag meta map (`{ slug,
  // name_i18n, parent }`) for the TagChips in both the "current tags"
  // row and (via pathLabelFor) the candidate list. Built once; closes
  // over `tagByKey` so it's cheap to recompute when the upstream
  // taxonomy changes. IF-15-01 polish 步 4: `parent` removed from Tag
  // and tagMap shape — derived from path-style slug first segment.
  const tagMap = useMemo<
    Record<string, Pick<Tag, 'slug' | 'name_i18n'>>
  >(() => {
    const out: Record<string, Pick<Tag, 'slug' | 'name_i18n'>> = {};
    for (const t of taxonomy) {
      out[`${t.dimension}:${t.slug}`] = {
        slug: t.slug,
        name_i18n: t.name_i18n,
      };
    }
    return out;
  }, [taxonomy]);
  const pathLabelFor = useCallback(
    (t: Tag): string => {
      // IF-15-01 polish 步 4: parent derived from slug first segment.
      const idx = t.slug.indexOf('/');
      if (idx === -1) return displayTagName(t, 'zh');
      const parentSlug = t.slug.slice(0, idx);
      const parentTag = tagByKey.get(`${t.dimension}:${parentSlug}`);
      const parentName = parentTag ? displayTagName(parentTag, 'zh') : parentSlug;
      return `${parentName}/${displayTagName(t, 'zh')}`;
    },
    [tagByKey],
  );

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

  // UC-13-01 (2026-07-16 UX) — sort each dim's tag list so a parent
  // and its children sit adjacent (e.g. `OCR` immediately followed
  // by `OCR/场景文字识别` and `OCR/文档智能`). The default declaration
  // order in `data/taxonomy.yml` separates them; the user asked for
  // path-style grouping so the chip rows match the parent/child UI
  // affordance we just added.
  const taxonomyByDim = useMemo(() => {
    const byDim: Record<Dimension, Tag[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain': [],
      industry: [],
    };
    for (const t of taxonomy) byDim[t.dimension].push(t);
    for (const dim of ALL_DIMS) byDim[dim].sort(compareByParentPath);
    return byDim;
  }, [taxonomy]);

  const q = query.trim().toLowerCase();
  const addableByDim = useMemo(() => {
    const out: Record<Dimension, Tag[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain': [],
      industry: [],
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

  // M14-T1 — O(1) lookup for AI-suggested candidate tags. A tag that has
  // already been applied lives in `tags[dim]` and is filtered out of
  // `addableByDim` (see above), so any match in this map corresponds to an
  // addable candidate — exactly the set we want to mark visually. The map's
  // presence check (`!== undefined`) doubles as the "is AI-suggested?" test
  // for the border + Sparkles decoration.
  const rationaleByKey = useMemo(() => {
    const m = new Map<string, { rationale?: string; confidence: number }>();
    for (const s of initialLlmSuggestedTags) {
      m.set(`${s.dimension}:${s.slug}`, {
        rationale: s.rationale,
        confidence: s.confidence,
      });
    }
    return m;
  }, [initialLlmSuggestedTags]);

  // UC-10-02 — evaluate dependency rules against the currently-applied shape.
  // `deps.isHidden(dim)` drives the grayed-placeholder rendering below.
  const deps = useTagDependencies(tags, dependencies);
  const dimHint = (dim: Dimension): string =>
    `当前 shape 不要求「${dim}」维度；如需仍可展开查看历史 tag，但不建议新增`;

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

      {!hasAnyCurrent ? (
        <p className="mt-2 text-sm text-muted-foreground">还没有 tag，从下方列表里选一些吧。</p>
      ) : (
        // Flat list of current tags — no per-dim header row, no dim prefix
        // on the chip itself. The chip color already conveys the dimension,
        // and the locale-aware display name (zh / en based on user setting —
        // currently hard-coded to 'zh' until a settings system lands) is
        // the only label. Iteration order follows ALL_DIMS so the visual
        // order is stable: shape → modality → task → domain-app.
        <div className="mt-3 flex flex-wrap gap-1.5">
          {ALL_DIMS.flatMap((dim) =>
            (tags[dim] ?? []).map((s) => {
              const t = taxonomy.find((x) => x.dimension === dim && x.slug === s);
              // 如果已选 tag 也在 llmSuggestedTags 里,带 Sparkles 标记 (与候选区的 sparkles 一致)
              const isLlmSuggested = rationaleByKey.has(`${dim}:${s}`);
              return (
                <TagChip
                  key={`${dim}:${s}`}
                  dimension={dim}
                  slug={s}
                  tag={t}
                  tagMap={tagMap}
                  size="md"
                  locale={locale}
                  showDim={false}
                  showSlug={false}
                  suggested={isLlmSuggested || undefined}
                  href={`/tags/${dim}/${s}`}
                  onRemove={readOnly ? undefined : () => removeTag(dim, s)}
                  removeLabel={`从该仓库移除 ${s} 标签`}
                />
              );
            }),
          )}
        </div>
      )}

      {/* M14-T1 — "添加 tag" panel. Collapsed by default to keep the detail
          page quiet. Inside the panel: re-suggest button, search input,
          candidate tag list. AI-suggested candidates get a dashed border +
          Sparkles icon (matches the convention previously used in the now-
          removed standalone AI 建议 bar). Hidden in readOnly mode. */}
      {!readOnly && (
        <div className="mt-5 border-t pt-4">
          <button
            type="button"
            onClick={() => setAddPanelOpen((v) => !v)}
            aria-expanded={addPanelOpen}
            className="inline-flex w-full items-center justify-between gap-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground focus:outline-none"
          >
            <span>添加 tag</span>
            {addPanelOpen ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {addPanelOpen && (
            <div className="mt-3 space-y-3">
              {/* Re-suggest + search row. ReSuggestButton owns its own LLM
                  error UI (amber chip) and 5-phase progress feedback, so we
                  just drop it in. The search input takes the remaining
                  width on the same row. */}
              <div className="flex flex-wrap items-center gap-2">
                <ReSuggestButton slug={slug} />
                <div className="relative min-w-[12rem] flex-1">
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
              </div>

              {!hasAnyAddable ? (
                <p className="text-sm text-muted-foreground">
                  {q
                    ? '没有可添加的 tag 匹配你的搜索。'
                    : '该仓库已应用了词表里的所有 tag。'}
                </p>
              ) : (
                <div className="space-y-3">
                  {ALL_DIMS.map((dim) => {
                    // UC-10-02 — hidden dims render as a grayed placeholder
                    // with a tooltip instead of an addable chip list. Applied
                    // (possibly-violating) tags for this dim still show in the
                    // "current tags" region above — soft rule, nothing removed.
                    if (deps.isHidden(dim)) {
                      return (
                        <div key={dim} data-dim-hidden="true">
                          <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {dim}
                          </div>
                          <HoverCard content={dimHint(dim)}>
                            <div
                              role="note"
                              aria-label={dimHint(dim)}
                              className="rounded-md border border-dashed bg-muted/40 px-3 py-2 text-xs italic text-muted-foreground"
                            >
                              当前 shape 不要求此维度，已隐藏可添加项
                            </div>
                          </HoverCard>
                        </div>
                      );
                    }
                    const list = addableByDim[dim];
                    if (list.length === 0) return null;
                    return (
                      <div key={dim}>
                        <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          {dim}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {list.map((t) => {
                            const sug = rationaleByKey.get(`${dim}:${t.slug}`);
                            const isSuggested = sug !== undefined;
                            const tip = isSuggested
                              ? `${sug!.rationale ?? ''}（置信度 ${(sug!.confidence * 100).toFixed(0)}%）`
                              : displayTagName(t, 'zh') +
                                (t.description ? ` — ${t.description}` : '');
                            return (
                              <HoverCard key={`add-${dim}:${t.slug}`} content={tip}>
                                <button
                                  type="button"
                                  aria-pressed={false}
                                  aria-label={`为该仓库添加 ${t.slug} 标签`}
                                  data-llm-suggested={isSuggested || undefined}
                                  data-llm-rationale={sug?.rationale ?? ''}
                                  data-llm-confidence={
                                    sug ? String(sug.confidence) : undefined
                                  }
                                  onClick={() => addTag(dim, t.slug)}
                                  className={
                                    isSuggested
                                      ? 'inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-xs transition-all focus:outline-none focus-visible:opacity-100'
                                      : 'rounded-md px-2 py-0.5 text-xs transition-all focus:outline-none focus-visible:opacity-100'
                                  }
                                  style={{
                                    background: `hsl(var(--tag-${dim}) / 0.15)`,
                                    color: `hsl(var(--tag-${dim}-fg))`,
                                  }}
                                >
                                  {isSuggested && (
                                    <Sparkles
                                      className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <code className="font-mono">{pathLabelFor(t)}</code>
                                </button>
                              </HoverCard>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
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
    'domain': t['domain'] ?? [],
    industry: t.industry ?? [],
  };
}