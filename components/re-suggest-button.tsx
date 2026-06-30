'use client';

/**
 * "Re-suggest tags" button — re-runs the LLM tagger against the metadata
 * already cached in the MD file (no GitHub fetch). Distinct from
 * `RefreshButton`, which re-fetches GitHub data first.
 *
 * On success the page is refreshed so the server-rendered
 * "Claude suggested" section picks up the new `llmSuggestedTags` from the
 * updated frontmatter.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Sparkles } from 'lucide-react';
import { reSuggestTagsAction } from '@/server/actions/repos';

export function ReSuggestButton({ slug }: { slug: string }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  function onClick() {
    setError(null);
    startTransition(async () => {
      try {
        await reSuggestTagsAction(slug);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  return (
    <span className="inline-flex items-center gap-2">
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
      {error && (
        <span className="text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
