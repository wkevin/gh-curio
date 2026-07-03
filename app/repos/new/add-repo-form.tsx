'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import { addRepoAction, type AddRepoResult } from '@/server/actions/repos';
import { isLlmEnabled } from '@/lib/llm-status';
import { friendlyActionError } from '@/lib/friendly-error';

export function AddRepoForm() {
  const [url, setUrl] = useState('');
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<AddRepoResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const llmEnabled = isLlmEnabled();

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
        // Jump to detail page after a short delay so the user can see the suggestions
        setTimeout(() => router.push(`/repos/${res.slug}`), 1500);
      } catch (err) {
        // Genuine throw (e.g. invalid URL, zod parse failure) — translate to
        // a Chinese message so the user isn't reading stack-trace English.
        setError(friendlyActionError(err));
      }
    });
  }

  if (result) {
    return (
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

        {result.suggestions.skipped && llmEnabled === false && null}

        {result.suggestions.tags.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-sm font-semibold">Suggested tags</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {result.enriched.map((t) => (
                <li key={`${t.dimension}:${t.slug}`} className="flex flex-wrap items-baseline gap-2">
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
                </li>
              ))}
            </ul>
            {result.suggestions.dropped.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Dropped {result.suggestions.dropped.length} suggestion(s) (not in taxonomy).
              </p>
            )}
            {result.suggestions.needsReview && (
              <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                ⚠ Low confidence — please review.
              </p>
            )}
          </div>
        ) : (
          !result.suggestions.skipped && !result.llmError && (
            <p className="mt-2 text-sm text-muted-foreground">
              No tags suggested. The LLM call may have failed or returned an empty result.
            </p>
          )
        )}

        <p className="mt-4 text-sm text-muted-foreground">Redirecting to detail page…</p>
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
          className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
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
        className="inline-flex items-center gap-2 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 disabled:opacity-50"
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
