'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Loader2,
  Sparkles,
  Square,
  SquareCheck,
} from 'lucide-react';
import {
  addRepoAction,
  updateRepoTagsAction,
  type AddRepoResult,
} from '@/server/actions/repos';
import { isLlmEnabled } from '@/lib/llm-status';
import { friendlyActionError } from '@/lib/friendly-error';
import type { TagBuckets } from '@/lib/frontmatter';
import type { EnrichedTagSuggestion } from '@/lib/llm';

/** Default confidence threshold for auto-checking a suggestion. Suggestions
 *  below this bar are pre-selected as unchecked — the user can still pick
 *  them, but the happy path doesn't bloat the repo with low-confidence tags. */
const DEFAULT_CONFIDENCE_THRESHOLD = 0.6;

/** Stable key for a suggestion (a tag is uniquely identified by
 *  `dimension:slug` within a single repo). */
function suggestionKey(s: { dimension: string; slug: string }): string {
  return `${s.dimension}:${s.slug}`;
}

/** Build a `TagBuckets` from a set of selected suggestion keys. Used both
 *  for the initial `Set` and for the "submit" payload. */
function bucketsForSelection(
  selected: ReadonlySet<string>,
  enriched: readonly EnrichedTagSuggestion[],
): TagBuckets {
  const out: TagBuckets = { shape: [], modality: [], task: [], 'domain-app': [] };
  for (const s of enriched) {
    if (selected.has(suggestionKey(s))) {
      out[s.dimension].push(s.slug);
    }
  }
  return out;
}

export function AddRepoForm() {
  const [url, setUrl] = useState('');
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<AddRepoResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Phase 1 (initial): the import is in flight / just finished. The user
  // sees a read-only summary and a "choose tags" form.
  // Phase 2 (applying): the user clicked "Apply & open" — we're writing
  // the selected tags via `updateRepoTagsAction`. The buttons are disabled
  // to prevent double-submits.
  const [isApplying, startApply] = useTransition();
  const [applyError, setApplyError] = useState<string | null>(null);
  const router = useRouter();
  const llmEnabled = isLlmEnabled();

  // Pre-fill the checkbox state when a new result lands. `useState`'s
  // initializer only runs once, so a fresh `result` (e.g. user re-submits
  // with a different URL) wouldn't otherwise reset the user's previous
  // selections. We sync `selected` to the pre-selection in an effect
  // keyed on the result.
  const initialSelection = useMemo(() => {
    if (!result) return null;
    const set = new Set<string>();
    for (const s of result.enriched) {
      if (s.confidence >= DEFAULT_CONFIDENCE_THRESHOLD) {
        set.add(suggestionKey(s));
      }
    }
    return set;
  }, [result]);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  useEffect(() => {
    setSelected(initialSelection);
  }, [initialSelection]);

  function toggle(key: string) {
    setSelected((prev) => {
      if (!prev) return prev;
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectAll() {
    if (!result) return;
    setSelected(new Set(result.enriched.map(suggestionKey)));
  }

  function clearAll() {
    setSelected(new Set());
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    startTransition(async () => {
      try {
        const res = await addRepoAction({ url });
        // If the GitHub scraper itself failed (404 / rate limit / network),
        // `res.githubError` is set and we stay on the form so the user can
        // edit the URL — we don't redirect to a half-broken detail page.
        if (res.githubError) {
          setError(res.githubError.message);
          return;
        }
        setResult(res);
      } catch (err) {
        // Genuine throw (e.g. invalid URL, zod parse failure) — translate to
        // a Chinese message so the user isn't reading stack-trace English.
        setError(friendlyActionError(err));
      }
    });
  }

  function applyAndGo() {
    if (!result || !selected) return;
    setApplyError(null);
    startApply(async () => {
      try {
        await updateRepoTagsAction({
          slug: result.slug,
          tags: bucketsForSelection(selected, result.enriched),
        });
        router.push(`/repos/${result.slug}`);
      } catch (err) {
        setApplyError(friendlyActionError(err));
      }
    });
  }

  function skipAndGo() {
    if (!result) return;
    router.push(`/repos/${result.slug}`);
  }

  if (result) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border bg-card p-6">
          <h2 className="text-lg font-semibold">
            Imported <code className="text-sm">{result.slug}</code>
          </h2>

          {result.llmError && (
            <div
              className="mt-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              role="status"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-medium">智能打标未完成</p>
                <p className="mt-0.5 text-amber-800 dark:text-amber-300">
                  {result.llmError.message}
                </p>
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  仓库已成功导入，可稍后在详情页点击「Re-suggest」重试。
                </p>
              </div>
            </div>
          )}

          {!llmEnabled && (
            <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
              <Sparkles className="inline h-4 w-4" /> LLM auto-tagging is disabled (no{' '}
              <code>ANTHROPIC_API_KEY</code>). Add one to <code>.env</code> to enable suggestions.
            </p>
          )}

          {result.suggestions.dropped.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              Dropped {result.suggestions.dropped.length} suggestion(s) (not in taxonomy).
            </p>
          )}
        </div>

        {/* Tag picker — only when we have something to pick from. With no
            suggestions, no LLM, or an LLM error, there's nothing to
            choose; show a one-click "go to detail" path instead. */}
        {result.enriched.length > 0 ? (
          <div className="rounded-lg border bg-card p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">Pick tags to apply</h3>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span>
                  Pre-selected at ≥{(DEFAULT_CONFIDENCE_THRESHOLD * 100).toFixed(0)}% confidence
                </span>
                <button
                  type="button"
                  onClick={selectAll}
                  className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={clearAll}
                  className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
                >
                  Clear
                </button>
              </div>
            </div>
            {result.suggestions.needsReview && (
              <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                Low confidence — review carefully.
              </p>
            )}
            <ul className="mt-3 space-y-2 text-sm">
              {result.enriched.map((t) => {
                const key = suggestionKey(t);
                const checked = selected?.has(key) ?? false;
                return (
                  <li key={key}>
                    <label
                      className="flex cursor-pointer flex-wrap items-baseline gap-2 rounded-md border border-transparent p-2 hover:border-muted-foreground/20 hover:bg-muted/40 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
                      data-testid={`suggestion-${key}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={() => toggle(key)}
                        aria-label={`Apply ${t.dimension} tag ${t.slug}`}
                      />
                      <span aria-hidden="true" className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center">
                        {checked ? (
                          <SquareCheck className="h-4 w-4 text-foreground" />
                        ) : (
                          <Square className="h-4 w-4 text-muted-foreground" />
                        )}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-xs"
                        style={{
                          background: `hsl(var(--tag-${t.dimension}) / 0.15)`,
                          color: `hsl(var(--tag-${t.dimension}))`,
                        }}
                      >
                        {t.dimension}
                      </span>
                      <code>{t.slug}</code>
                      <span className="font-medium">{t.name}</span>
                      {t.description && (
                        <span className="text-xs text-muted-foreground">— {t.description}</span>
                      )}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {(t.confidence * 100).toFixed(0)}%
                      </span>
                      {t.rationale && (
                        <span className="basis-full text-xs text-muted-foreground">
                          — {t.rationale}
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>

            {applyError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span className="min-w-0">{applyError}</span>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={applyAndGo}
                disabled={isApplying}
                className="inline-flex items-center gap-2 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
              >
                {isApplying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Applying…
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    Apply {selected?.size ?? 0} tag{(selected?.size ?? 0) === 1 ? '' : 's'} &amp; open
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={skipAndGo}
                disabled={isApplying}
                className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted focus:outline-none disabled:opacity-50"
              >
                Skip tagging
              </button>
            </div>
          </div>
        ) : (
          !result.suggestions.skipped &&
          !result.llmError && (
            <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
              No tags suggested. The LLM call may have failed or returned an empty result.
              <div className="mt-3">
                <button
                  type="button"
                  onClick={skipAndGo}
                  className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted focus:outline-none"
                >
                  Open detail page
                </button>
              </div>
            </div>
          )
        )}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor="url" className="block text-sm font-medium">
          GitHub URL
        </label>
        <input
          id="url"
          name="url"
          type="text"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://github.com/facebook/react  or  owner/name"
          className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none"
          disabled={isPending}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span className="min-w-0">{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={isPending || !url}
        className="inline-flex items-center gap-2 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Fetching & tagging…
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" />
            Import & suggest tags
          </>
        )}
      </button>

      {!llmEnabled && (
        <p className="text-xs text-muted-foreground">
          Tip: set <code>ANTHROPIC_API_KEY</code> in <code>.env</code> to enable AI tag
          suggestions.
        </p>
      )}
    </form>
  );
}
