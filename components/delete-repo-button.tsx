'use client';

/**
 * Delete-repo button for the repo detail page. Confirms, then calls
 * `deleteRepoAction({ hard: false })` (soft delete — moves the MD to
 * `$USER_ROOT/.trash/`) and routes to `/` on success. Hard delete is
 * intentionally not exposed from this button: the soft delete is the
 * undoable one, and the `/trash` page is the only place a permanent
 * delete is reachable (with its own confirm).
 *
 * Confirmation uses native `confirm()` to stay consistent with the
 * rest of the app's "no toast / no modal lib" stance (see
 * `delete-tag-button.tsx` and `taxonomy-manager.tsx`).
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2 } from 'lucide-react';
import { deleteRepoAction } from '@/server/actions/repos';
import { friendlyActionError } from '@/lib/friendly-error';

interface DeleteRepoButtonProps {
  slug: string;
  /** Human-readable title (used in the confirm prompt). */
  title: string;
}

export function DeleteRepoButton({ slug, title }: DeleteRepoButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    if (
      !confirm(
        `删除 "${title}" (${slug})？文件会移动到回收站，可在 /trash 恢复。`,
      )
    ) {
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await deleteRepoAction({ slug, hard: false });
        router.push('/');
      } catch (e) {
        setError(friendlyActionError(e));
      }
    });
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={isPending}
        className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-background px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 focus:outline-none disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
        title={`将 "${title}" 移入回收站（可从 /trash 恢复）`}
      >
        {isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Trash2 className="h-3.5 w-3.5" />
        )}
        删除
      </button>
      {error && (
        <span className="text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
