'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RefreshCw } from 'lucide-react';
import { refreshRepoAction } from '@/server/actions/repos';
import { friendlyActionError } from '@/lib/friendly-error';

interface RefreshButtonProps {
  slug: string;
}

/**
 * Calls `refreshRepoAction` and re-fetches the page data on success.
 * Used on the repo detail page header.
 *
 * Both scraper failures (`githubError`) and LLM failures (`llmError`) come
 * back as data, not throws — we surface them as a small inline error so
 * the user can see WHY the refresh didn't fully apply. Truly fatal throws
 * (bad slug, missing MD file) still bubble up via `catch`, and we run them
 * through `friendlyActionError` to translate the raw English message.
 */
export function RefreshButton({ slug }: RefreshButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await refreshRepoAction(slug);
        if (res.githubError) {
          setError(res.githubError.message);
          return;
        }
        if (res.llmError) {
          setError(res.llmError.message);
          return;
        }
        router.refresh();
      } catch (err) {
        setError(friendlyActionError(err));
      }
    });
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={isPending}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-sm font-medium hover:bg-accent focus:outline-none disabled:opacity-50"
        title="Re-fetch metadata from GitHub and re-run Claude tag suggestions"
      >
        {isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <RefreshCw className="h-3.5 w-3.5" />
        )}
        Refresh
      </button>
      {error && (
        <span className="text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
