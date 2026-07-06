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
  /**
   * M13-T1 — when `false`, the row's "永久删除" button is hidden (the
   * destructive per-item empty operation). Restoring a trashed repo is
   * always allowed — it's the soft-delete counterpart and not gated by
   * the visibility matrix. The default of `true` preserves the pre-
   * M13-T1 behaviour for any caller that hasn't been updated yet.
   */
  canEmptyTrash?: boolean;
}

export function TrashRowActions({ slug, title, canEmptyTrash = true }: TrashRowActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState<'restore' | 'purge' | null>(null);
  const [error, setError] = useState<string | null>(null);

  function onRestore() {
    if (!confirm(`将 "${title}" (${slug}) 恢复到仓库列表？`)) return;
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
        `永久删除 "${title}" (${slug})？此操作不可撤销——文件会立即从磁盘移除。`,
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
        title={`将 "${title}" 恢复回仓库列表`}
      >
        {busy === 'restore' ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <RotateCcw className="h-3 w-3" />
        )}
        恢复
      </button>
      {canEmptyTrash && (
        <button
          type="button"
          onClick={onPurge}
          disabled={isPending}
          className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-background px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 focus:outline-none disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
          title={`永久删除 "${title}"（不可撤销）`}
        >
          {busy === 'purge' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Trash2 className="h-3 w-3" />
          )}
          永久删除
        </button>
      )}
      {error && (
        <span className="basis-full text-right text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
