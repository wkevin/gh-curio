'use client';

/**
 * Delete-tag button for the tag detail page. Confirms, then calls
 * `deleteTagAction({ cascade: true })` and routes back to `/tags` on success.
 *
 * The confirmation dialog is intentionally native `confirm()` — keeping it
 * dependency-free, mirroring the rest of the app's "no toast library" stance.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2 } from 'lucide-react';
import { deleteTagAction } from '@/server/actions/tags';
import type { Dimension } from '@/lib/tag-types';

interface DeleteTagButtonProps {
  dimension: Dimension;
  slug: string;
  /** Human-readable label of the tag (used in the confirm prompt). */
  name: string;
}

export function DeleteTagButton({ dimension, slug, name }: DeleteTagButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onClick() {
    if (
      !confirm(
        `删除 tag "${name}" (${dimension}:${slug}) 并从所有仓库移除？此操作不可撤销。`,
      )
    ) {
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await deleteTagAction({ dimension, slug, cascade: true });
        router.push('/tags');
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
        className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-background px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 focus:outline-none disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
        title={`删除 tag "${name}" 并从所有引用它的仓库中移除`}
      >
        {isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Trash2 className="h-3.5 w-3.5" />
        )}
        删除 tag
      </button>
      {error && (
        <span className="text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}