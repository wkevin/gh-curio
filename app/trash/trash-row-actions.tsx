'use client';

/**
 * Restore + Permanently-delete buttons for a single trashed-repo row.
 *
 * The confirmation dialogs use the project's native `confirm()` pattern
 * (see `delete-tag-button.tsx` / `taxonomy-manager.tsx`) to stay
 * dependency-free. Restore is fully recoverable so its confirm is short;
 * permanent delete is irreversible so it gets a more explicit prompt.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { restoreRepoAction, purgeTrashedRepoAction } from '@/server/actions/repos';
import { friendlyActionError } from '@/lib/friendly-error';

interface TrashRowActionsProps {
  slug: string;
  /** Human-readable title for the confirm prompts. */
  title: string;
}

export function TrashRowActions({ slug, title }: TrashRowActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState<'restore' | 'purge' | null>(null);
  const [error, setError] = useState<string | null>(null);

  function onRestore() {
    if (!confirm(`Restore "${title}" (${slug}) to the repo list?`)) return;
    setError(null);
    setBusy('restore');
    startTransition(async () => {
      try {
        await restoreRepoAction({ slug });
        router.refresh();
      } catch (e) {
        setError(friendlyActionError(e));
      } finally {
        setBusy(null);
      }
    });
  }

  function onPurge() {
    if (
      !confirm(
        `Permanently delete "${title}" (${slug})? This cannot be undone — the file is removed from disk immediately.`,
      )
    ) {
      return;
    }
    setError(null);
    setBusy('purge');
    startTransition(async () => {
      try {
        await purgeTrashedRepoAction({ slug });
        router.refresh();
      } catch (e) {
        setError(friendlyActionError(e));
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        onClick={onRestore}
        disabled={isPending}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent focus:outline-none disabled:opacity-50"
        title={`Move "${title}" back to the live repo list`}
      >
        {busy === 'restore' ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <RotateCcw className="h-3 w-3" />
        )}
        Restore
      </button>
      <button
        type="button"
        onClick={onPurge}
        disabled={isPending}
        className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-background px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 focus:outline-none disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
        title={`Permanently delete "${title}" (irreversible)`}
      >
        {busy === 'purge' ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Trash2 className="h-3 w-3" />
        )}
        Permanently delete
      </button>
      {error && (
        <span className="basis-full text-right text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
