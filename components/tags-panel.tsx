'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BookmarkPlus, Check, ListChecks, Pencil, Tag, Trash2, X, Download, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/i18n/locale-client';
import {
  addViewAction,
  deleteViewAction,
  renameViewAction,
  reorderViewsAction,
  updateViewTagsAction,
  type AddViewInput,
} from '@/server/actions/views';
import type { SavedView } from '@/lib/view-schema';
import { useLocalViews } from '@/lib/local-views';

/**
 * UC-05-04 — expandable views panel (replaces the old dropdown bar).
 *
 * All views are tiled inline (no dropdown). Two sources render side-by-side,
 * deduped by id, colour-differentiated:
 *   - **admin / shared** views come from the server store (IF-04-05,
 *     `$USER_ROOT/views.json`) — visible to every admin session. Rendered
 *     with a solid brand-highlight tile.
 *   - **user / local** views live in `localStorage` (IF-04-13) — private to
 *     this browser. Rendered with a neutral outlined tile.
 *
 * Save target is decided by role: an authenticated admin saves to the
 * server (shared); everyone else saves locally. Delete / rename dispatch to
 * whichever store the tile came from. The active view is reflected by the
 * `?saved=<id>` URL param (unchanged from the old bar).
 */

type ViewSource = 'admin' | 'user';
type PanelView = SavedView & { source: ViewSource };

export function TagsPanel({
  serverViews,
  activeId,
  isAdmin,
  isStale = false,
}: {
  serverViews: SavedView[];
  activeId: string | null;
  isAdmin: boolean;
  /**
   * UC-05-04 优化升级 #1 — when true, the currently `?saved=<id>` view
   * is in URL but its content no longer matches the URL-only filter
   * state (tags / sort / view-set). We dim its highlight so the user
   * sees the view is "kept but inactive" without losing the bookmark.
   */
  isStale?: boolean;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const { t } = useLocale();
  const [isPending, startTransition] = useTransition();
  const local = useLocalViews();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  // UC-05-04 优化升级 — edit-tags mode: when set, the matching tile
  // expands to show its current tag list with + / - controls. Only one
  // tile can be in edit mode at a time.
  const [editingId, setEditingId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState<{ id: string; source: ViewSource } | null>(null);

  // Merge + dedup by id — server (admin) wins on collision so a stray local
  // copy can never shadow a shared view.
  const merged: PanelView[] = useMemo(() => {
    const byId = new Map<string, PanelView>();
    for (const v of local.views) byId.set(v.id, { ...v, source: 'user' });
    for (const v of serverViews) byId.set(v.id, { ...v, source: 'admin' });
    return [...byId.values()];
  }, [serverViews, local.views]);

  const captureCurrent = (): Omit<AddViewInput, 'name'> & { id: string } => {
    const tags = sp.getAll('tag');
    const view = sp.get('view') === 'list' ? 'list' : 'card';
    const sortRaw = sp.get('sort') ?? 'fetchedAt:desc';
    const [by, order] = sortRaw.split(':');

    const parsedTags = tags
      .map((raw) => {
        let mode: 'include' | 'exclude' = 'include';
        let rest = raw;
        if (rest.startsWith('+') || rest.startsWith('=') || rest.startsWith('-')) {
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
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      id: crypto.randomUUID(),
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
    if (isAdmin) {
      startTransition(async () => {
        try {
          await addViewAction({ ...draft, name });
          router.push(buildApplyUrl(draft, draft.id));
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        const view: SavedView = { ...draft, name, createdAt: Date.now() };
        local.addView(view);
        router.push(buildApplyUrl(view, view.id));
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleApply = (view: PanelView) => {
    router.push(buildApplyUrl(view, view.id));
  };

  // IF-04-13 优化升级 — export local views to a JSON file for cross-device
  // migration. (Only local/user views are portable; admin views are already
  // server-shared.)
  const handleExport = () => {
    const blob = new Blob([local.exportViews()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gh-curio-views.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const { added, skipped } = local.importViews(await file.text());
      window.alert(t('view.import.result').replace('{added}', String(added)).replace('{skipped}', String(skipped)));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  // Drag reorder — only WITHIN a source (admin/admin or user/user); dropping
  // onto a different source is a no-op. Persists to the matching store.
  const handleDropOn = (target: PanelView) => {
    const drag = dragging;
    setDragging(null);
    if (!drag || drag.source !== target.source || drag.id === target.id) return;
    const ids = merged.filter((v) => v.source === target.source).map((v) => v.id);
    const from = ids.indexOf(drag.id);
    const to = ids.indexOf(target.id);
    if (from === -1 || to === -1) return;
    ids.splice(from, 1);
    ids.splice(to, 0, drag.id);
    if (target.source === 'user') {
      local.reorderViews(ids);
    } else {
      startTransition(async () => {
        try {
          await reorderViewsAction({ orderedIds: ids });
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    }
  };

  const clearActive = () => {
    const params = new URLSearchParams(sp.toString());
    params.delete('saved');
    router.push(params.toString() ? `/?${params.toString()}` : '/');
  };

  const handleDelete = (view: PanelView) => {
    if (!window.confirm(t('view.delete.confirm'))) return;
    const afterDelete = () => {
      if (activeId === view.id) clearActive();
      else router.refresh();
    };
    if (view.source === 'admin') {
      startTransition(async () => {
        try {
          await deleteViewAction({ id: view.id });
          afterDelete();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      local.deleteView(view.id);
      afterDelete();
    }
  };

  const startRename = (view: PanelView) => {
    setRenaming(view.id);
    setDraftName(view.name);
  };

  const commitRename = (view: PanelView) => {
    const name = draftName.trim();
    if (!name || name === view.name) {
      setRenaming(null);
      return;
    }
    if (view.source === 'admin') {
      startTransition(async () => {
        try {
          await renameViewAction({ id: view.id, name });
          setRenaming(null);
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.renameView(view.id, name);
        setRenaming(null);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const startEditTags = (view: PanelView) => {
    setEditingId(view.id);
  };

  const cancelEditTags = () => {
    setEditingId(null);
  };

  const commitEditTags = (view: PanelView, nextTags: SavedView['tags']) => {
    if (view.source === 'admin') {
      startTransition(async () => {
        try {
          await updateViewTagsAction({ id: view.id, tags: nextTags });
          setEditingId(null);
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.updateTags(view.id, nextTags);
        setEditingId(null);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  return (
    <div className="rounded-md border bg-muted/30 px-3 py-2 space-y-2" role="group" aria-label="tag 集合">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">tag 集合</span>
        {!creating && (
          <button
            type="button"
            onClick={startCreate}
            className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground hover:text-foreground focus:outline-none"
            title="新建 tag 集合"
            aria-label="新建 tag 集合"
          >
            <Plus className="h-3 w-3" />
            新建
          </button>
        )}
      </div>
      {merged.length === 0 && !creating && (
        <p className="text-xs text-muted-foreground">暂无 tag 集合;点 + 新建。</p>
      )}
      <div className="flex flex-wrap gap-1">
        {merged.map((v) => {

      {merged.map((v) => {
        // UC-05-04 优化升级 #1 — `active` ring condition only fires when
        // the saved view's content actually matches the URL state. If
        // the user has since edited chip selection (or the URL's
        // `?sort=` / `?view=`), the view stays "kept" (URL still has
        // `?saved=<id>`) but stops looking selected — the user can
        // re-click it to reactivate, or click the X button to drop it.
        const active = activeId === v.id && !isStale;
        const isStaleMatch = activeId === v.id && isStale;
        const isAdminView = v.source === 'admin';
        return (
          <div
            key={v.id}
            className={cn(
              'contents',
              isAdminView ? 'is-admin' : 'is-user',
            )}
          >
            <div
              draggable={renaming !== v.id}
              onDragStart={() => setDragging({ id: v.id, source: v.source })}
              onDragOver={(e) => {
                if (dragging && dragging.source === v.source) e.preventDefault();
              }}
              onDrop={() => handleDropOn(v)}
              onDragEnd={() => setDragging(null)}
              className={cn(
                'group inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors',
                isAdminView
                  ? 'border-transparent bg-foreground/90 text-background hover:bg-foreground'
                  : 'border-border bg-card text-foreground hover:bg-muted',
                active && 'ring-2 ring-ring ring-offset-1 ring-offset-background',
                isStaleMatch && 'opacity-50 ring-1 ring-dashed ring-muted-foreground/40 ring-offset-1 ring-offset-background',
                dragging?.id === v.id && 'opacity-50',
                'cursor-grab active:cursor-grabbing',
              )}
              title={
                isStaleMatch
                  ? `${v.name}: URL filter has drifted from the saved view — click to reactivate, or use the × button to drop`
                  : undefined
              }
            >
              {renaming === v.id ? (
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={() => commitRename(v)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename(v);
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  className="w-24 rounded border border-input bg-background px-1 py-0.5 text-xs text-foreground focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => handleApply(v)}
                  className="max-w-[12rem] truncate font-medium focus:outline-none"
                  title={v.name}
                >
                  {v.name}
                </button>
              )}

              <span
                className={cn(
                  'rounded px-1 text-[10px] leading-none opacity-70',
                  isAdminView ? 'bg-background/20' : 'bg-muted-foreground/10',
                )}
              >
                {isAdminView ? t('view.badge.admin') : t('view.badge.user')}
              </span>

              <button
                type="button"
                onClick={() => startEditTags(v)}
                aria-label={`${t('view.rename.aria')}: ${v.name} — 编辑 tag`}
                disabled={isPending}
                title="编辑该 collection 的 tag 列表"
                className="rounded p-0.5 opacity-100 transition-opacity hover:opacity-100 focus:opacity-100 group-hover:opacity-100"
              >
                <Tag className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => startRename(v)}
                aria-label={`${t('view.rename.aria')}: ${v.name}`}
                disabled={isPending}
                title="重命名"
                className="rounded p-0.5 opacity-100 transition-opacity hover:opacity-100 focus:opacity-100 group-hover:opacity-100"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => handleDelete(v)}
                aria-label={`${t('view.delete.aria')}: ${v.name}`}
                disabled={isPending}
                className="rounded p-0.5 opacity-100 transition-opacity hover:opacity-100 focus:opacity-100 group-hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
            {editingId === v.id && (
              <TagEditForm
                view={v}
                onSave={(t) => commitEditTags(v, t)}
                onCancel={cancelEditTags}
              />
            )}
            <button
              type="button"
              onClick={() => startEditTags(v)}
              title="编辑该 collection 的 tag 列表"
              className="w-full basis-full rounded border border-dashed border-muted-foreground/30 bg-background/50 px-2 py-1 text-left text-[11px] text-muted-foreground hover:border-muted-foreground/60 hover:bg-background hover:text-foreground focus:outline-none"
            >
              tags: <strong className="font-mono text-foreground">{v.tags.length}</strong>
              {' · '}
              <span className="underline">编辑</span>
            </button>
          </div>
        );
      })}

      {activeId && (
        <button
          type="button"
          onClick={clearActive}
          aria-label={t('view.clearActive')}
          className="inline-flex items-center rounded-md border border-border bg-card px-1.5 py-1 text-muted-foreground hover:text-foreground focus:outline-none"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      <button
        type="button"
        onClick={handleSave}
        aria-label={isAdmin ? t('view.save.shared') : t('view.save.local')}
        title={isAdmin ? t('view.save.shared') : t('view.save.local')}
        disabled={isPending}
        className="inline-flex items-center gap-1 rounded-md border border-dashed border-border bg-card px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <BookmarkPlus className="h-3.5 w-3.5" />
      </button>

      {/* Export / import local views (cross-device migration). */}
      <button
        type="button"
        onClick={handleExport}
        aria-label={t('view.export')}
        title={t('view.export')}
        className="inline-flex items-center rounded-md border border-border bg-card px-1.5 py-1 text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <Download className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => importInputRef.current?.click()}
        aria-label={t('view.import')}
        title={t('view.import')}
        className="inline-flex items-center rounded-md border border-border bg-card px-1.5 py-1 text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <Upload className="h-3.5 w-3.5" />
      </button>
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/**
 * UC-05-04 优化升级 — TagEditForm: inline editor for one collection's
 * `tags[]`. Renders a chip list with a × per tag (remove), a small
 * "add tag" form (dim select + slug text input), and Save / Cancel
 * buttons. The form is fully controlled; the parent handles the actual
 * server / localStorage persist via `onSave(nextTags)`.
 *
 * Validation is intentionally minimal — we surface dup-slug-on-same-dim
 * inline so the user notices; taxonomy / dependency-rule constraints
 * are the parent's responsibility (so this stays a pure UI shell).
 */
function TagEditForm({
  view,
  onSave,
  onCancel,
}: {
  view: PanelView;
  onSave: (tags: SavedView['tags']) => void;
  onCancel: () => void;
}) {
  const [tags, setTags] = useState<SavedView['tags']>(() => view.tags.map((t) => ({ ...t })));
  const [newDim, setNewDim] = useState<'shape' | 'modality' | 'task' | 'domain'>('shape');
  const [newSlug, setNewSlug] = useState('');
  const [dupWarn, setDupWarn] = useState(false);

  function addTag() {
    const slug = newSlug.trim();
    if (!slug) return;
    if (tags.some((t) => t.dim === newDim && t.slug === slug)) {
      setDupWarn(true);
      return;
    }
    setDupWarn(false);
    setTags((cur) => [...cur, { dim: newDim, slug, mode: 'include' }]);
    setNewSlug('');
  }

  function removeAt(idx: number) {
    setTags((cur) => cur.filter((_, i) => i !== idx));
    setDupWarn(false);
  }

  function toggleMode(idx: number) {
    setTags((cur) =>
      cur.map((t, i) => (i === idx ? { ...t, mode: t.mode === 'include' ? 'exclude' : 'include' } : t)),
    );
  }

  return (
    <div
      className="w-full basis-full space-y-2 rounded-md border border-muted-foreground/30 bg-muted/40 p-2"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
          tags ({tags.length})
        </span>
        {tags.length === 0 && (
          <span className="text-xs text-muted-foreground">(空 — add some below)</span>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        {tags.map((t, idx) => (
          <span
            key={`${t.dim}:${t.slug}:${idx}`}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-xs"
          >
            <span className="font-mono text-[10px] text-muted-foreground">{t.dim}/</span>
            <span className="font-mono">{t.slug}</span>
            <button
              type="button"
              onClick={() => toggleMode(idx)}
              title={`mode: ${t.mode}(click 切换)`}
              className={cn(
                'rounded px-1 text-[10px] font-mono',
                t.mode === 'exclude' ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' : 'bg-muted',
              )}
            >
              {t.mode === 'exclude' ? '−' : '+'}
            </button>
            <button
              type="button"
              onClick={() => removeAt(idx)}
              aria-label={`移除 ${t.dim}/${t.slug}`}
              className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus:outline-none"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <select
          value={newDim}
          onChange={(e) => {
            setNewDim(e.target.value as typeof newDim);
            setDupWarn(false);
          }}
          className="rounded border border-input bg-background px-1 py-0.5 text-xs"
        >
          <option value="shape">shape</option>
          <option value="modality">modality</option>
          <option value="task">task</option>
          <option value="domain">domain</option>
        </select>
        <input
          value={newSlug}
          onChange={(e) => {
            setNewSlug(e.target.value);
            setDupWarn(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addTag();
            }
          }}
          placeholder="slug"
          className="w-32 rounded border border-input bg-background px-2 py-0.5 text-xs focus:outline-none"
        />
        <button
          type="button"
          onClick={addTag}
          disabled={!newSlug.trim()}
          className="inline-flex items-center rounded border bg-background px-2 py-0.5 text-xs hover:bg-accent disabled:opacity-30 focus:outline-none"
        >
          + 添加
        </button>
        {dupWarn && <span className="text-xs text-amber-700 dark:text-amber-400">同 dim 已有此 slug</span>}
      </div>
      <div className="flex items-center gap-1 text-xs">
        <button
          type="button"
          onClick={() => onSave(tags)}
          disabled={
            // Disable if no change vs view.tags OR
            // (changed but dim has duplicate slugs) — the dup warn above
            // already signals; the button-stay-enabled gives the user a
            // chance to save anyway (server validates).
            JSON.stringify(tags) === JSON.stringify(view.tags)
          }
          className="inline-flex items-center gap-1 rounded bg-foreground px-2 py-0.5 text-background hover:opacity-90 disabled:opacity-30 focus:outline-none"
        >
          <Check className="h-3 w-3" />
          保存
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 text-xs hover:bg-accent focus:outline-none"
        >
          <X className="h-3 w-3" />
          取消
        </button>
        <span className="ml-auto text-[10px] text-muted-foreground">
          Enter 提交 · mode 切换 + / −
        </span>
      </div>
    </div>
  );
}

/**
 * Build the URL that activates `view` and clears any conflicting filter
 * params (so the saved view's tag selection becomes the sole source).
 * `id` is always set here so the recalled view shows as active.
 */
function buildApplyUrl(
  view: { tags: SavedView['tags']; view: 'card' | 'list'; sort: SavedView['sort'] },
  id: string,
): string {
  const params = new URLSearchParams();
  for (const tag of view.tags) {
    const prefix = tag.mode === 'exclude' ? '-' : '+';
    params.append('tag', `${prefix}${tag.dim}/${tag.slug}`);
  }
  if (view.view !== 'card') params.set('view', view.view);
  if (view.sort.by !== 'fetchedAt' || view.sort.order !== 'desc') {
    params.set('sort', `${view.sort.by}:${view.sort.order}`);
  }
  params.set('saved', id);
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}
