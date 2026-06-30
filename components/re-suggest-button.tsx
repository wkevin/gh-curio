'use client';

/**
 * "Re-suggest tags" button — re-runs the LLM tagger against the metadata
 * already cached in the MD file (no GitHub fetch). Distinct from
 * `RefreshButton`, which re-fetches GitHub data first.
 *
 * On success the page is refreshed so the server-rendered
 * "Claude suggested" section picks up the new `llmSuggestedTags` from the
 * updated frontmatter.
 *
 * LLM errors no longer throw from `reSuggestTagsAction` — they come back as
 * `result.llmError` with a pre-translated Chinese message. We surface that
 * here as a small inline amber tooltip-style indicator next to the button.
 * Repo-level errors (bad slug, repo not found) still throw.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import { reSuggestTagsAction } from '@/server/actions/repos';

export function ReSuggestButton({ slug }: { slug: string }) {
  const [isPending, startTransition] = useTransition();
  const [llmError, setLlmError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const router = useRouter();

  function onClick() {
    setLlmError(null);
    setFatal(null);
    startTransition(async () => {
      try {
        const result = await reSuggestTagsAction(slug);
        if (result.llmError) {
          setLlmError(result.llmError.message);
        } else {
          router.refresh();
        }
      } catch (e) {
        // Repo-level errors (bad slug, missing file, …) — not an LLM issue.
        setFatal(e instanceof Error ? e.message : String(e));
      }
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={isPending}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent disabled:opacity-50"
        title="Re-run Claude's tag suggestions using the metadata already in the MD file. Does not hit GitHub."
      >
        {isPending ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Sparkles className="h-3 w-3" />
        )}
        {isPending ? 'Re-suggesting…' : 'Re-suggest'}
      </button>
      {llmError && (
        <span
          className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          role="status"
        >
          <AlertTriangle className="h-3 w-3" />
          {llmError}
        </span>
      )}
      {fatal && (
        <span className="text-xs text-red-600 dark:text-red-400" role="alert">
          {fatal}
        </span>
      )}
    </span>
  );
}
