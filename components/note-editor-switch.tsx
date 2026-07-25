'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';
import { cn } from '@/lib/utils';

/**
 * IF-10-04 — client-side switch between the plain (textarea) and rich
 * (Tiptap) note editors. Updates `?editor=plain|rich` so the choice is
 * bookmarkable and survives reload. Default = plain (no behaviour change
 * for existing users).
 *
 * Rendered as a small pill group above the editor — the actual editor
 * instance is chosen in the server component (`app/repos/[...slug]/page.tsx`
 * and `app/tags/[dim]/[slug]/page.tsx`) based on the same query param, so
 * we never ship both editor bundles to a client that has already chosen
 * one.
 */
export function NoteEditorSwitch() {
  const router = useRouter();
  const sp = useSearchParams();
  const current = sp.get('editor') === 'rich' ? 'rich' : 'plain';

  const set = useCallback(
    (next: 'plain' | 'rich') => {
      const params = new URLSearchParams(sp.toString());
      if (next === 'plain') params.delete('editor');
      else params.set('editor', next);
      const qs = params.toString();
      router.replace(qs ? `?${qs}` : '?', { scroll: false });
    },
    [router, sp],
  );

  return (
    <div className="inline-flex rounded-md border bg-card p-0.5 text-xs">
      <button
        type="button"
        onClick={() => set('plain')}
        aria-pressed={current === 'plain'}
        className={cn(
          'rounded px-2 py-1 focus:outline-none',
          current === 'plain' ? 'bg-muted-foreground text-background' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        Plain
      </button>
      <button
        type="button"
        onClick={() => set('rich')}
        aria-pressed={current === 'rich'}
        className={cn(
          'rounded px-2 py-1 focus:outline-none',
          current === 'rich' ? 'bg-muted-foreground text-background' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        Rich
      </button>
    </div>
  );
}