'use client';

import { useState, useTransition, useRef, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bookmark, BookmarkPlus, ChevronDown, Trash2, Pencil, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/i18n/locale-client';
import {
  addViewAction,
  deleteViewAction,
  renameViewAction,
  type AddViewInput,
} from '@/server/actions/views';
import type { SavedView } from '@/lib/view-store';

/**
 * UC-05-04 — saved-views bar.
 *
 * A compact dropdown that lets the user:
 *   - Save the current filter (tag selection + view mode + sort) as a named view
 *   - Recall a saved view (navigates to `?saved=<id>&...` so the page hydrates
 *     from that view's filter state)
 *   - Delete / rename an existing view
 *
 * The active saved view is reflected by the `?saved=` URL param, which is
 * parsed on the server. Clearing the filter (no tags, no sort) doesn't
 * auto-deselect the active view — the user explicitly clicks "×" on the
 * chip to clear it. This avoids the surprising behavior of "I clicked one
 * tag to add and the whole saved view went away."
 */
export function SavedViewsBar({
  views,
  activeId,
}: {
  views: SavedView[];
  activeId: string | null;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const { t } = useLocale();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close on outside click — same UX as the native <select> element.
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
        setRenaming(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const activeView = views.find((v) => v.id === activeId) ?? null;

  const captureCurrent = (): AddViewInput => {
    // Read the live URL state — we don't have direct access to the
    // TagFilterBar's selection, but the URL is the source of truth for
    // what the server actually applied. Server re-parses for security.
    const tags = sp.getAll('tag');
    const view = sp.get('view') === 'list' ? 'list' : 'card';
    const sortRaw = sp.get('sort') ?? 'fetchedAt:desc';
    const [by, order] = sortRaw.split(':');

    const parsedTags = tags.map((raw) => {
      let mode: 'include' | 'exclude' = 'include';
      let rest = raw;
      if (rest.startsWith('+') || rest.startsWith('=') || rest.startsWith('-')) {
        // UC-13-03 — the legacy `=` (only) prefix migrates to `include`.
        mode = rest[0] === '-' ? 'exclude' : 'include';
        rest = rest.slice(1);
      }
      const decoded = decodeURIComponent(rest);
      const slashIdx = decoded.indexOf('/');
      if (slashIdx === -1) return null;
      const dim = decoded.slice(0, slashIdx);
      const slug = decoded.slice(slashIdx + 1);
      if (!['shape', 'modality', 'task', 'domain'].includes(dim)) return null;
      return { dim: dim as 'shape' | 'modality' | 'task' | 'domain', slug, mode };
    }).filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      id: crypto.randomUUID(),
      name: '', // filled by the prompt below
      tags: parsedTags,
      view,
      sort: {
        by: (by as AddViewInput['sort']['by']) ?? 'fetchedAt',
        order: (order as 'asc' | 'desc') ?? 'desc',
      },
    };
  };

  const handleSave = () => {
    const draft = captureCurrent();
    const name = window.prompt(t('view.save.prompt'), t('view.save.defaultName'));
    if (!name) return;
    startTransition(async () => {
      try {
        await addViewAction({ ...draft, name });
        router.push(buildApplyUrl(draft, name));
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    });
  };

  const handleApply = (view: SavedView) => {
    setOpen(false);
    router.push(buildApplyUrl(view, view.name, view.id));
  };

  const handleDelete = (id: string) => {
    if (!window.confirm(t('view.delete.confirm'))) return;
    startTransition(async () => {
      try {
        await deleteViewAction({ id });
        // If we just deleted the active view, clear the `?saved=` param too.
        if (activeId === id) {
          const params = new URLSearchParams(sp.toString());
          params.delete('saved');
          router.push(params.toString() ? `/?${params.toString()}` : '/');
        } else {
          router.refresh();
        }
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    });
  };

  const handleRename = (id: string, currentName: string) => {
    setRenaming(id);
    setDraftName(currentName);
  };

  const commitRename = () => {
    if (!renaming || !draftName.trim()) {
      setRenaming(null);
      return;
    }
    startTransition(async () => {
      try {
        await renameViewAction({ id: renaming, name: draftName.trim() });
        setRenaming(null);
        router.refresh();
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    });
  };

  return (
    <div ref={popoverRef} className="relative inline-block">
      <div className="inline-flex items-center gap-1 rounded-md border bg-card p-0.5 text-xs">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          disabled={isPending}
          className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium text-muted-foreground hover:text-foreground focus:outline-none"
        >
          <Bookmark className="h-3.5 w-3.5" />
          {activeView ? activeView.name : t('view.bar.label')}
          <ChevronDown className="h-3 w-3" />
        </button>
        {activeId && (
          <button
            type="button"
            onClick={() => {
              const params = new URLSearchParams(sp.toString());
              params.delete('saved');
              router.push(params.toString() ? `/?${params.toString()}` : '/');
            }}
            aria-label={t('view.clearActive')}
            className="inline-flex items-center rounded px-1 py-1 text-muted-foreground hover:text-foreground focus:outline-none"
          >
            <X className="h-3 w-3" />
          </button>
        )}
        <button
          type="button"
          onClick={handleSave}
          aria-label={t('view.save.aria')}
          disabled={isPending}
          className="inline-flex items-center rounded px-1.5 py-1 text-muted-foreground hover:text-foreground focus:outline-none"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
        </button>
      </div>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-1 w-72 rounded-md border bg-card p-1 shadow-lg"
        >
          {views.length === 0 ? (
            <p className="p-3 text-xs text-muted-foreground">{t('view.empty')}</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto">
              {views.map((v) => (
                <li
                  key={v.id}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted',
                    activeId === v.id && 'bg-muted',
                  )}
                >
                  {renaming === v.id ? (
                    <input
                      autoFocus
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                      className="flex-1 rounded border border-input bg-background px-1.5 py-0.5 text-xs focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleApply(v)}
                      className="flex-1 truncate text-left"
                      title={v.name}
                    >
                      {v.name}
                    </button>
                  )}
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleRename(v.id, v.name)}
                      aria-label={`${t('view.rename.aria')}: ${v.name}`}
                      className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(v.id)}
                      aria-label={`${t('view.delete.aria')}: ${v.name}`}
                      className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Build the URL that activates `view` and clears any conflicting filter
 * params (so the saved view's tag selection becomes the sole source).
 *
 * If `id` is provided (recall from dropdown), add `?saved=<id>` so the
 * page knows which saved view is "active" and can show it in the chip.
 * If `id` is omitted (save action), skip the param — the dropdown will
 * refresh via revalidatePath and the next interaction picks the new view
 * up automatically.
 */
function buildApplyUrl(
  view: { tags: SavedView['tags']; view: 'card' | 'list'; sort: SavedView['sort'] },
  _name: string,
  id?: string,
): string {
  const params = new URLSearchParams();
  // Drop existing tag / view / sort — the saved view is the new source of truth.
  for (const t of view.tags) {
    const prefix = t.mode === 'exclude' ? '-' : '+';
    params.append('tag', `${prefix}${t.dim}/${t.slug}`);
  }
  if (view.view !== 'card') params.set('view', view.view);
  if (view.sort.by !== 'fetchedAt' || view.sort.order !== 'desc') {
    params.set('sort', `${view.sort.by}:${view.sort.order}`);
  }
  if (id) params.set('saved', id);
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}