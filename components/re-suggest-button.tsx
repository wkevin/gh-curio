'use client';

/**
 * "Re-suggest tags" button — re-runs the LLM tagger against the metadata
 * already cached in the MD file (no GitHub fetch). Distinct from
 * `RefreshButton`, which re-fetches GitHub data first.
 *
 * On success the page is refreshed so the `TagEditor`'s AI-suggested row
 * picks up the new `llmSuggestedTags` from the updated frontmatter.
 *
 * LLM errors no longer throw from `reSuggestTagsAction` — they come back as
 * `result.llmError` with a pre-translated Chinese message. We surface that
 * here as a small inline amber tooltip-style indicator next to the button.
 * Repo-level errors (bad slug, repo not found) still throw.
 *
 * M14-T1: this button is now embedded inside the `TagEditor` AI-suggested
 * bar (replaces the previously standalone "Claude 建议的 tag" section on the
 * detail page). The component itself stays a reusable primitive — the
 * page just no longer hosts its own wrapping section.
 *
 * UX: the underlying Server Action is opaque (one network call, returns
 * ReSuggestResult). We split the perceived flow into four phases so the user
 * sees motion and progress instead of one long spinner:
 *   idle → preparing → asking → saving → done → idle
 * 200ms gaps between phases give just enough time to register the
 * transition. When the Server Action is later replaced with a streaming
 * implementation, only the timing logic here needs to change.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import { reSuggestTagsAction } from '@/server/actions/repos';
import { friendlyActionError } from '@/lib/friendly-error';

type Phase = 'idle' | 'preparing' | 'asking' | 'saving' | 'done';

const PHASE_DONE_MS = 800;
const PHASE_PREP_MS = 200;
const PHASE_SAVE_MS = 200;

export function ReSuggestButton({ slug }: { slug: string }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [llmError, setLlmError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const router = useRouter();

  function onClick() {
    if (phase !== 'idle') return;
    setLlmError(null);
    setFatal(null);
    setPhase('preparing');

    const prepareTimer = setTimeout(() => setPhase('asking'), PHASE_PREP_MS);

    void (async () => {
      let result;
      try {
        result = await reSuggestTagsAction(slug);
      } catch (e) {
        // Repo-level errors (bad slug, missing file, …) — not an LLM issue.
        // Translate to Chinese so the user doesn't see raw English.
        clearTimeout(prepareTimer);
        setFatal(friendlyActionError(e));
        setPhase('idle');
        return;
      }

      if (result.llmError) {
        clearTimeout(prepareTimer);
        setLlmError(result.llmError.message);
        setPhase('idle');
        return;
      }

      setPhase('saving');
      const saveTimer = setTimeout(() => {
        router.refresh();
        setPhase('done');
        const doneTimer = setTimeout(() => setPhase('idle'), PHASE_DONE_MS);
        // Stash on window-less closure: rely on the fact that we don't accept
        // a second click while in 'done' (early-return above) so a stale
        // timer firing after a real re-run is impossible in practice.
        void doneTimer;
      }, PHASE_SAVE_MS);
      void saveTimer;
    })();
  }

  const isBusy = phase !== 'idle' && phase !== 'done';
  const showSpinner = phase === 'asking';

  const label = (() => {
    switch (phase) {
      case 'preparing':
        return '准备中…';
      case 'asking':
        return '询问 AI 中…';
      case 'saving':
        return '保存中…';
      case 'done':
        return '✓ 完成';
      case 'idle':
      default:
        return '重新建议';
    }
  })();

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={isBusy}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent focus:outline-none disabled:opacity-50"
        title="基于 MD 文件中已有的元数据，让 AI 重新跑一遍 tag 建议，不打 GitHub。"
      >
        {showSpinner ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Sparkles className="h-3 w-3" />
        )}
        {label}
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
