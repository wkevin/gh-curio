'use client';

/**
 * UC-05-04 优化升级 #8 (2026-07-30 flesh, "fully inline" redesign) —
 * tag collections sidebar.
 *
 * Previous attempt (#7) introduced a ⋮ kebab menu + nested `TagEditForm`
 * to keep row height compact. That made the panel feel disjointed:
 *  - editing a view's tags lived in a separate sub-form below the row,
 *    disconnected from the tags it was editing
 *  - the per-row menu had 4 actions (rename / edit-tags / duplicate /
 *    delete), most of which could be replaced by inline gestures
 *  - the save action ("+ 新建") was a small primary button next to the
 *    header — users reported "根据当前 tag 新建视图" wasn't discoverable
 *
 * This version collapses everything into a single inline edit surface:
 *
 *   ┌──────────────────────────────────────────────────────┐
 *   │  视图 (3)                                            │
 *   ├──────────────────────────────────────────────────────┤
 *   │  当有 tag 筛选时:                                    │
 *   │  ┌────────────────────────────────────────────────┐  │
 *   │  │  名字 [____________] [保存]                     │  │
 *   │  └────────────────────────────────────────────────┘  │
 *   │                                                      │
 *   │  ★ 我的视图                                    ×       │  ← active
 *   │  [shape/lib ×] [task/gen ×]                            │  ← chip 编辑
 *   │  [dim ▼] [slug ___] [+]                                 │  ← 加 tag
 *   │  [退出]  [↻ 更新当前筛选]                              │
 *   │                                                      │
 *   │  工作视图                                        ×       │  ← 非 active
 *   │  [shape/lib ×] [task/gen ×]                            │
 *   │  [dim ▼] [slug ___] [+]                                 │
 *   │                                                      │
 *   │  ──────────────────────────────────────────────────  │
 *   │  [↓ 导出] [↑ 导入]                                    │
 *   └──────────────────────────────────────────────────────┘
 *
 * Design decisions (against prior versions):
 *  - **No menus / no sub-forms.** Every action lives on the row's own
 *    surface (chip × for remove, row × for delete, click-name for
 *    rename, [+] for add). Keeps the whole view in one glance.
 *  - **Save bar replaces 「+ 新建」 button.** When the user has any tag
 *    in `?tag=...`, the save bar appears at top with a name input +
 *    保存 button. One click after typing. Pre-fills empty (uses
 *    default name on submit). No multi-step reveal.
 *  - **Tag chips are the editing surface.** Click a chip's text to
 *    toggle include (default) ↔ exclude (red dash prefix). Click the
 *    small × on the chip to remove it. The [+] picker always sits
 *    immediately below the chip row.
 *  - **Active view is just a highlighted row** (border + faint bg),
 *    not a separate hero card. Same inline editing applies — the
 *    user can edit an active view's tags without leaving the view
 *    (URL doesn't change until they apply).
 *  - **「更新当前筛选」** stays as a one-click shortcut on the active
 *    row when the URL filter has drifted from the stored tags.
 *
 * Backed by the same `useLocalTagPresets` hook + server actions as
 * the prior version (addTagPresetAction / deleteTagPresetAction /
 * renameTagPresetAction / updateTagPresetTagsAction). The data path
 * didn't change; only the UI did.
 */

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  Download,
  ListChecks,
  Plus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/i18n/locale-client';
import {
  addTagPresetAction,
  deleteTagPresetAction,
  renameTagPresetAction,
  updateTagPresetTagsAction,
  type AddTagPresetInput,
} from '@/server/actions/views';
import type { RepoPreset } from '@/lib/tag-presets-schema';
import { useLocalTagPresets } from '@/lib/use-local-tag-presets';
import { parseOperatorParam, serializeOperatorParam, type Operators } from '@/lib/repo-filter';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';

type ViewSource = 'admin' | 'user';
type PanelView = RepoPreset & { source: ViewSource };

const DEFAULT_PRESET_NAME = '我的视图';

export function TagCollectionsPanel({
  serverViews,
  activeId,
  isAdmin,
  isStale = false,
}: {
  serverViews: RepoPreset[];
  activeId: string | null;
  isAdmin: boolean;
  isStale?: boolean;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const { t } = useLocale();
  const [isPending, startTransition] = useTransition();
  const local = useLocalTagPresets();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  // Per-row inline-edit-state for the [+] picker (keyed by view id so
  // each row has its own draft input + selected dim).
  const [picker, setPicker] = useState<{
    viewId: string;
    dim: Dimension;
    slug: string;
    dupWarn: boolean;
  } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveName, setSaveName] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);
  // The save bar's name input — autofocus when it appears so the user
  // can just start typing without an extra click.
  const saveInputRef = useRef<HTMLInputElement>(null);

  // Merge + dedup by id — server (admin) wins on collision.
  const merged: PanelView[] = useMemo(() => {
    const byId = new Map<string, PanelView>();
    for (const v of local.presets) byId.set(v.id, { ...v, source: 'user' });
    for (const v of serverViews) byId.set(v.id, { ...v, source: 'admin' });
    return [...byId.values()];
  }, [serverViews, local.presets]);

  const activeView = activeId ? merged.find((v) => v.id === activeId) : null;
  const otherViews = merged.filter((v) => v.id !== activeId);
  const ordered = activeView ? [activeView, ...otherViews] : merged;

  /**
   * Capture the current URL state into a `RepoPreset` draft. Mirrors
   * the production `?tag=...` / `?view=...` / `?sort=...` / `?op=...`
   * format produced by `<TagFilterBar>` and other writers.
   */
  const captureCurrent = (): Omit<AddTagPresetInput, 'name'> & { id: string } => {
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
        if (!(ALL_DIMS as readonly string[]).includes(dim)) return null;
        return { dim: dim as Dimension, slug, mode };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      id:
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `view-${Date.now()}`,
      tags: parsedTags,
      view,
      sort: {
        by: (by as AddTagPresetInput['sort']['by']) ?? 'fetchedAt',
        order: (order as 'asc' | 'desc') ?? 'desc',
      },
      operators: parseOperatorParam(sp.get('op') ?? undefined),
    };
  };

  const hasAnySelection = sp.getAll('tag').length > 0;

  // Auto-focus the save input when the bar appears, so the user can
  // immediately type a name and Enter to save.
  useEffect(() => {
    if (hasAnySelection) {
      saveInputRef.current?.focus();
    }
  }, [hasAnySelection]);

  const handleSave = () => {
    if (!hasAnySelection) return;
    setSaveError(null);
    const name = saveName.trim() || DEFAULT_PRESET_NAME;
    const draft = captureCurrent();

    if (isAdmin) {
      startTransition(async () => {
        try {
          await addTagPresetAction({ ...draft, name });
          setSaveName('');
          // Drop the save bar by clearing the filter? No — keep it so
          // the user can save another. They can click × on the bar to
          // hide it (handled by clearing the filter or by Esc).
          router.refresh();
        } catch (err) {
          setSaveError(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      const view: RepoPreset = { ...draft, name, createdAt: Date.now() };
      local.addPreset(view);
      setSaveName('');
    }
  };

  const handleApply = (view: PanelView) => {
    router.push(buildApplyUrl(view, view.id));
  };

  /**
   * Update the active view's tags/operators/sort/view to match the
   * current URL state — preserves the view's id + name + createdAt.
   */
  const handleUpdateActive = () => {
    if (!activeView) return;
    const draft = captureCurrent();
    const saveUpdate = (ops: Operators) => {
      if (activeView.source === 'admin') {
        startTransition(async () => {
          try {
            await updateTagPresetTagsAction({
              id: activeView.id,
              tags: draft.tags,
              operators: ops,
            });
            router.refresh();
          } catch (err) {
            window.alert(err instanceof Error ? err.message : String(err));
          }
        });
      } else {
        try {
          local.setPresetTags(activeView.id, draft.tags);
          local.setPresetOps(activeView.id, ops);
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      }
    };
    saveUpdate(draft.operators ?? {});
  };

  const handleExport = () => {
    const blob = new Blob([local.exportPresets()], { type: 'application/json' });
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
      const { added, skipped } = local.importPresets(await file.text());
      window.alert(
        t('view.import.result').replace('{added}', String(added)).replace('{skipped}', String(skipped)),
      );
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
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
          await deleteTagPresetAction({ id: view.id });
          afterDelete();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      local.deletePreset(view.id);
      afterDelete();
    }
  };

  // ── Inline chip edits ──────────────────────────────────────────────

  const addTag = (view: PanelView) => {
    if (!picker) return;
    const slug = picker.slug.trim();
    if (!slug) return;
    if (view.tags.some((t) => t.dim === picker.dim && t.slug === slug)) {
      setPicker({ ...picker, dupWarn: true });
      return;
    }
    const next = [...view.tags, { dim: picker.dim, slug, mode: 'include' as const }];
    commitTags(view, next, view.operators ?? {});
    setPicker({ viewId: view.id, dim: picker.dim, slug: '', dupWarn: false });
  };

  const removeTag = (view: PanelView, idx: number) => {
    const next = view.tags.filter((_, i) => i !== idx);
    commitTags(view, next, view.operators ?? {});
  };

  const toggleMode = (view: PanelView, idx: number) => {
    const next = view.tags.map((t, i) =>
      i === idx ? { ...t, mode: t.mode === 'include' ? ('exclude' as const) : ('include' as const) } : t,
    );
    commitTags(view, next, view.operators ?? {});
  };

  /** Apply a new tags/operators list to a view (admin or local). */
  const commitTags = (
    view: PanelView,
    tags: RepoPreset['tags'],
    operators: Operators,
  ) => {
    if (view.source === 'admin') {
      startTransition(async () => {
        try {
          await updateTagPresetTagsAction({ id: view.id, tags, operators });
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.setPresetTags(view.id, tags);
        local.setPresetOps(view.id, operators);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  // ── Inline rename ───────────────────────────────────────────────────

  const startRename = (view: PanelView) => {
    setRenaming(view.id);
    setDraftName(view.name);
  };

  const commitRename = (view: PanelView) => {
    const name = draftName.trim();
    setRenaming(null);
    if (!name || name === view.name) return;
    if (view.source === 'admin') {
      startTransition(async () => {
        try {
          await renameTagPresetAction({ id: view.id, name });
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.renamePreset(view.id, name);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  return (
    <div className="space-y-1.5" aria-label={t('view.bar.label')}>
      {/* ── Save bar ────────────────────────────────────────────────
          Renders only when the user has a tag filter active. This is
          the discoverable "用当前 tag 创建视图" affordance — one
          input + one button, no menu, no popup. */}
      {hasAnySelection && (
        <div className="space-y-1 rounded-md border border-primary/30 bg-primary/5 p-2">
          <label className="block text-[10px] font-medium uppercase tracking-wide text-primary">
            用当前 {sp.getAll('tag').length} 个 tag 保存为新视图
          </label>
          <div className="flex items-center gap-1">
            <input
              ref={saveInputRef}
              value={saveName}
              onChange={(e) => {
                setSaveName(e.target.value);
                setSaveError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                }
                if (e.key === 'Escape') {
                  setSaveName('');
                  setSaveError(null);
                }
              }}
              placeholder={DEFAULT_PRESET_NAME}
              className="min-w-0 flex-1 rounded border border-input bg-background px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <button
              type="button"
              onClick={handleSave}
              disabled={isPending}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isPending ? '保存中…' : '保存'}
            </button>
          </div>
          {saveError && (
            <p role="alert" className="text-[11px] text-red-700 dark:text-red-400">
              {saveError}
            </p>
          )}
        </div>
      )}

      {/* ── Header ─────────────────────────────────────────────────
          Just the title + count. The "新建" button is replaced by the
          contextual save bar above. */}
      <div className="flex items-center justify-between px-1 pt-1">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <ListChecks className="h-3.5 w-3.5" />
          {t('view.bar.label')}
          <span className="rounded-full bg-muted px-1.5 text-[10px] font-normal text-muted-foreground">
            {merged.length}
          </span>
        </span>
      </div>

      {/* ── View list ──────────────────────────────────────────────
          Every row is fully editable inline: rename name, click chips
          to toggle include/exclude, chip × to remove, [+] picker to
          add, row × to delete. Active view is rendered first + has
          a faint highlight ring. */}
      {ordered.length === 0 ? (
        <p className="px-1 py-2 text-xs text-muted-foreground">{t('view.empty')}</p>
      ) : (
        <ul className="space-y-1.5">
          {ordered.map((v) => {
            const isActive = activeId === v.id;
            const isActiveStale = isActive && isStale;
            return (
              <li
                key={v.id}
                className={cn(
                  'rounded-md border p-2 transition-colors',
                  isActive
                    ? 'border-primary/40 bg-primary/5'
                    : 'border-border bg-card hover:bg-accent/50',
                  isActiveStale && 'opacity-70',
                )}
              >
                {/* Row head: name (click to rename) + delete × */}
                <div className="flex items-center justify-between gap-1">
                  <div className="flex min-w-0 flex-1 items-center gap-1">
                    {isActive && (
                      <span aria-hidden="true" className="shrink-0 text-xs leading-none text-primary">
                        ★
                      </span>
                    )}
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
                        className="min-w-0 flex-1 rounded border border-input bg-background px-1.5 py-0.5 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleApply(v)}
                        onDoubleClick={() => startRename(v)}
                        aria-label={`视图 ${v.name} (单击应用 / 双击重命名)`}
                        title="单击应用 / 双击重命名"
                        className="min-w-0 flex-1 truncate text-left text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        {v.name}
                      </button>
                    )}
                    {v.source === 'admin' && (
                      <span
                        className="shrink-0 rounded bg-muted px-1 text-[9px] uppercase tracking-wide text-muted-foreground"
                        title="共享视图"
                      >
                        共享
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(v)}
                    aria-label={`删除 ${v.name}`}
                    title="删除视图"
                    className="shrink-0 rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-red-950/40"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>

                {/* Tag chips — inline-editable */}
                <TagChipRow
                  view={v}
                  onToggleMode={(idx) => toggleMode(v, idx)}
                  onRemove={(idx) => removeTag(v, idx)}
                />

                {/* Inline [+] picker — adds new tag without leaving the row */}
                <TagPickerRow
                  view={v}
                  picker={picker?.viewId === v.id ? picker : null}
                  onOpen={(dim) =>
                    setPicker({
                      viewId: v.id,
                      dim,
                      slug: '',
                      dupWarn: false,
                    })
                  }
                  onSlugChange={(slug) =>
                    setPicker((p) => (p && p.viewId === v.id ? { ...p, slug, dupWarn: false } : p))
                  }
                  onAdd={() => addTag(v)}
                  onClose={() => setPicker(null)}
                  disabled={isPending}
                />

                {/* Active-view actions: exit + update-current */}
                {isActive && (
                  <div className="mt-2 flex items-center gap-1.5 border-t pt-2">
                    <button
                      type="button"
                      onClick={clearActive}
                      className="inline-flex h-6 items-center gap-1 rounded border bg-background px-2 text-[11px] hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-3 w-3" />
                      退出
                    </button>
                    <button
                      type="button"
                      onClick={handleUpdateActive}
                      disabled={isPending || !hasAnySelection}
                      title={hasAnySelection ? '把当前筛选存到这个视图' : '当前筛选已与本视图一致'}
                      className="inline-flex h-6 items-center gap-1 rounded border bg-background px-2 text-[11px] hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <RefreshCw className="h-3 w-3" />
                      更新当前筛选
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* ── Footer — export / import ─────────────────────────────────── */}
      <div className="flex items-center justify-between border-t pt-2 text-[10px] text-muted-foreground">
        <button
          type="button"
          onClick={handleExport}
          aria-label={t('view.export')}
          title={t('view.export')}
          className="inline-flex items-center gap-1 rounded px-1 hover:text-foreground focus:outline-none"
        >
          <Download className="h-3 w-3" />
          导出 JSON
        </button>
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          aria-label={t('view.import')}
          title={t('view.import')}
          className="inline-flex items-center gap-1 rounded px-1 hover:text-foreground focus:outline-none"
        >
          <Upload className="h-3 w-3" />
          导入 JSON
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept="application/json"
          onChange={(e) => {
            handleImportFile(e.target.files?.[0]);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────── */
/*  Subcomponents                                                          */
/* ────────────────────────────────────────────────────────────────────── */

/**
 * Tag chip row for one view. Each chip:
 *  - click on the text (incl. the dim/slug labels) → toggle
 *    include ↔ exclude (red dash prefix on exclude)
 *  - click on the chip's × → remove that tag
 *
 * The "+ add" affordance lives in `TagPickerRow` directly below this.
 */
function TagChipRow({
  view,
  onToggleMode,
  onRemove,
}: {
  view: PanelView;
  onToggleMode: (idx: number) => void;
  onRemove: (idx: number) => void;
}) {
  if (view.tags.length === 0) {
    return (
      <p className="mt-1 truncate text-[10px] text-muted-foreground">(无 tag)</p>
    );
  }
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {view.tags.map((t, idx) => {
        const exclude = t.mode === 'exclude';
        return (
          <span
            key={`${t.dim}:${t.slug}:${idx}`}
            className={cn(
              'group inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[11px] transition-colors',
              exclude
                ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
                : 'border-border bg-background text-foreground hover:bg-accent',
            )}
          >
            <button
              type="button"
              onClick={() => onToggleMode(idx)}
              aria-label={`${exclude ? '排除' : '包含'} ${t.dim}/${t.slug} (点击切换)`}
              title={`${exclude ? '排除' : '包含'} (点击切换)`}
              className="inline-flex items-center gap-1 rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span className="font-mono text-[9px] opacity-60">{t.dim}/</span>
              <span className="font-mono">{t.slug}</span>
              <span className={cn('text-[10px] font-bold opacity-70', exclude && 'text-red-600')}>
                {exclude ? '−' : '+'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(idx)}
              aria-label={`移除 ${t.dim}/${t.slug}`}
              title="移除此 tag"
              className="rounded p-0.5 text-muted-foreground hover:bg-red-100 hover:text-red-700 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring dark:hover:bg-red-950/60"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        );
      })}
    </div>
  );
}

/**
 * The "+ add tag" picker. When closed (no picker for this view),
 * renders a single "+ 添加" pill that opens the picker on click.
 * When open, renders dim-select + slug-input + Enter-to-add.
 */
function TagPickerRow({
  view,
  picker,
  onOpen,
  onSlugChange,
  onAdd,
  onClose,
  disabled,
}: {
  view: PanelView;
  picker: { viewId: string; dim: Dimension; slug: string; dupWarn: boolean } | null;
  onOpen: (dim: Dimension) => void;
  onSlugChange: (slug: string) => void;
  onAdd: () => void;
  onClose: () => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (picker) inputRef.current?.focus();
  }, [picker?.viewId, picker?.dim]);

  if (!picker) {
    return (
      <button
        type="button"
        onClick={() => onOpen('shape')}
        disabled={disabled}
        className="mt-1 inline-flex items-center gap-0.5 rounded border border-dashed border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:border-foreground/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Plus className="h-2.5 w-2.5" />
        添加 tag
      </button>
    );
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      <select
        value={picker.dim}
        onChange={(e) => onOpen(e.target.value as Dimension)}
        className="rounded border border-input bg-background px-1 py-0.5 text-[11px] focus:outline-none"
      >
        {ALL_DIMS.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </select>
      <input
        ref={inputRef}
        value={picker.slug}
        onChange={(e) => onSlugChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onAdd();
          }
          if (e.key === 'Escape') {
            onClose();
          }
        }}
        placeholder="slug"
        className="w-24 rounded border border-input bg-background px-1.5 py-0.5 text-[11px] focus:outline-none focus:ring-1 focus:ring-ring"
      />
      <button
        type="button"
        onClick={onAdd}
        disabled={!picker.slug.trim()}
        className="inline-flex items-center gap-0.5 rounded bg-primary px-1.5 py-0.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Check className="h-2.5 w-2.5" />
        添加
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label="取消添加"
        className="inline-flex items-center rounded px-1 py-0.5 text-[11px] text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        ×
      </button>
      {picker.dupWarn && (
        <span className="text-[10px] text-amber-700 dark:text-amber-400">同 dim 已有此 slug</span>
      )}
    </div>
  );
}

/**
 * URL-form helper for the active saved view. Includes `?saved=<id>`,
 * `?tag=...`, `?view=...`, `?sort=...`, and IF-23-01 `?op=...`.
 */
function buildApplyUrl(
  view: {
    tags: RepoPreset['tags'];
    view: 'card' | 'list';
    sort: RepoPreset['sort'];
    operators?: Operators;
  },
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
  const opParam = serializeOperatorParam(view.operators ?? {});
  if (opParam) params.set('op', opParam);
  params.set('saved', id);
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}