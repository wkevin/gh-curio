'use client';

/**
 * UC-05-04 优化升级 #5 (2026-07-25 flesh) — the tag-collection UI gets
 * collapsed from the row-of-tiles (`<TagsPanel>`) into a single dropdown
 * button living next to the `<TagFilterBar>` head.
 *
 * Dropdown contents (4 sections per flesh spec):
 *   1. 「保存当前为新集合」 — disabled if no tag selection
 *   2. 集合列表 — admin (server) + user (localStorage) deduplicated by id
 *   3. each tile hosts inline edit-mode (replace tag list + operators)
 *   4. 「导出当前集合」 — only enabled when an active saved view exists
 *
 * Old `TagsPanel` (flat inline tiles + separate 编辑 / 导出 buttons) is
 * intentionally removed in favor of this single trigger per `首屏顶部无
 * 「共 X 个集合 / 编辑 / 导出」三行` requirement. The dual-source
 * mechanism (`lib/tag-presets-store.ts` admin + `lib/local-tag-presets.ts`
 * user) is unchanged — only its presentation moves into the popover.
 */
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  Download,
  ListChecks,
  Pencil,
  Save,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/i18n/locale-client';
import {
  addTagPresetAction,
  deleteTagPresetAction,
  renameTagPresetAction,
  reorderTagPresetsAction,
  updateTagPresetTagsAction,
  type AddTagPresetInput,
} from '@/server/actions/views';
import type { RepoPreset } from '@/lib/tag-presets-schema';
import { useLocalTagPresets } from '@/lib/use-local-tag-presets';
import { parseOperatorParam, serializeOperatorParam, type Operators } from '@/lib/repo-filter';

type ViewSource = 'admin' | 'user';
type PanelView = RepoPreset & { source: ViewSource };

export function TagCollectionsDropdown({
  serverViews,
  activeId,
  isAdmin,
  isStale = false,
}: {
  serverViews: RepoPreset[];
  activeId: string | null;
  isAdmin: boolean;
  /**
   * UC-05-04 优化升级 #1 — when true, the currently `?saved=<id>` view
   * is in URL but its content no longer matches the URL-only filter state.
   * We dim its highlight so the user sees the view is "kept but inactive"
   * without losing the bookmark.
   */
  isStale?: boolean;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const { t } = useLocale();
  const [isPending, startTransition] = useTransition();
  const local = useLocalTagPresets();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Dropdown open state — closed by default so the page top has only the
  // trigger button (per flesh 「首屏顶部无「共 X 个集合 / 编辑 / 导出」三行」).
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!(e.target instanceof Node)) return;
      if (popoverRef.current?.contains(e.target)) return;
      if (triggerRef.current?.contains(e.target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Merge + dedup by id — server (admin) wins on collision so a stray local
  // copy can never shadow a shared view.
  const merged: PanelView[] = useMemo(() => {
    const byId = new Map<string, PanelView>();
    for (const v of local.presets) byId.set(v.id, { ...v, source: 'user' });
    for (const v of serverViews) byId.set(v.id, { ...v, source: 'admin' });
    return [...byId.values()];
  }, [serverViews, local.presets]);

  // Capture the current URL state into a `RepoPreset` draft. Used both
  // for "保存当前为新集合" (Section 1) and when binding a saved view to
  // a no-name placeholder.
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
        if (!['shape', 'modality', 'task', 'domain'].includes(dim)) return null;
        return { dim: dim as 'shape' | 'modality' | 'task' | 'domain', slug, mode };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto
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

  // True when there's any selection to persist. Used to gate the
  // "保存当前为新集合" button — a no-selection save creates a useless
  // empty collection.
  const hasAnySelection = sp.getAll('tag').length > 0;

  const handleSave = () => {
    if (!hasAnySelection) {
      window.alert('请先选 tag');
      return;
    }
    const draft = captureCurrent();
    const name = window.prompt(t('view.save.prompt'), t('view.save.defaultName'));
    if (!name) return;
    if (isAdmin) {
      startTransition(async () => {
        try {
          await addTagPresetAction({ ...draft, name });
          // The draft has all the URL-binding fields (tags / view / sort /
          // operators); name lives separately on the preset itself.
          router.push(buildApplyUrl(draft, draft.id));
          setOpen(false);
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        const view: RepoPreset = { ...draft, name, createdAt: Date.now() };
        local.addPreset(view);
        router.push(buildApplyUrl(view, view.id));
        setOpen(false);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleApply = (view: PanelView) => {
    router.push(buildApplyUrl(view, view.id));
    setOpen(false);
  };

  // IF-04-13 优化升级 — export local views to a JSON file for cross-device
  // migration. (Only local/user views are portable; admin views are already
  // server-shared.)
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
          setRenaming(null);
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.renamePreset(view.id, name);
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

  const commitEditTags = (
    view: PanelView,
    next: { tags: RepoPreset['tags']; operators: Operators },
  ) => {
    if (view.source === 'admin') {
      startTransition(async () => {
        try {
          await updateTagPresetTagsAction({
            id: view.id,
            tags: next.tags,
            operators: next.operators,
          });
          setEditingId(null);
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.setPresetTags(view.id, next.tags);
        local.setPresetOps(view.id, next.operators);
        setEditingId(null);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs focus:outline-none',
          open || activeId
            ? 'border-muted-foreground/30 bg-foreground/5 text-foreground'
            : 'border-dashed border-border bg-card text-muted-foreground hover:text-foreground',
        )}
        title={t('view.bar.label')}
      >
        <ListChecks className="h-3.5 w-3.5" />
        <span>{t('view.bar.label')}</span>
        {activeId && !isStale && (
          <span className="ml-1 rounded bg-muted-foreground px-1 text-[10px] leading-none text-background">
            ●
          </span>
        )}
        <span aria-hidden="true" className="text-[10px]">▾</span>
      </button>

      {open && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={t('view.bar.label')}
          className={cn(
            'absolute left-0 top-full z-50 mt-1 w-80 rounded-md border bg-popover p-2 shadow-lg',
            'space-y-2 text-xs',
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {t('view.bar.label')}
            </span>
            {activeId && (
              <button
                type="button"
                onClick={() => {
                  clearActive();
                  setOpen(false);
                }}
                aria-label={t('view.clearActive')}
                className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground hover:text-foreground focus:outline-none"
              >
                <X className="h-3 w-3" />
                {t('view.clearActive')}
              </button>
            )}
          </div>

          {/* 1. 保存当前为新集合 — disabled when no tag selected (per flesh
              「无选中时阻断」). */}
          <button
            type="button"
            onClick={handleSave}
            disabled={isPending || !hasAnySelection}
            aria-label={isAdmin ? t('view.save.shared') : t('view.save.local')}
            title={
              hasAnySelection
                ? isAdmin
                  ? t('view.save.shared')
                  : t('view.save.local')
                : '请先选 tag'
            }
            className={cn(
              'inline-flex w-full items-center gap-1 rounded-md border px-2 py-1 focus:outline-none',
              hasAnySelection
                ? 'border-border bg-card text-foreground hover:bg-muted'
                : 'cursor-not-allowed border-dashed border-muted-foreground/30 text-muted-foreground/50',
            )}
          >
            <Save className="h-3.5 w-3.5" />
            <span>保存当前为新集合</span>
          </button>

          {/* 4. 导出当前集合 — only enabled when an active saved view
              exists (per flesh 「在有 active 集合时可用」). */}
          {activeId && (
            <button
              type="button"
              onClick={handleExport}
              aria-label={t('view.export')}
              title="导出当前 collection 为 JSON(跨设备迁移)"
              className="inline-flex w-full items-center gap-1 rounded-md border px-2 py-1 text-foreground hover:bg-muted focus:outline-none"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出当前集合</span>
            </button>
          )}

          {/* 2. 集合列表 — admin/user sources deduped by id. */}
          {merged.length === 0 ? (
            <p className="px-1 py-1 text-muted-foreground">{t('view.empty')}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 border-t pt-2">
              {merged.map((v) => {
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
                      className={cn(
                        'group inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs transition-colors',
                        isAdminView
                          ? 'border-transparent bg-muted-foreground text-background hover:bg-muted-foreground'
                          : 'border-border bg-card text-foreground hover:bg-muted',
                        active && 'ring-2 ring-ring ring-offset-1 ring-offset-background',
                        isStaleMatch &&
                          'opacity-50 ring-1 ring-dashed ring-muted-foreground/40 ring-offset-1 ring-offset-background',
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
                          className="max-w-[10rem] truncate font-medium focus:outline-none"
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
                        className="rounded p-0.5 opacity-0 transition-opacity hover:opacity-100 focus:opacity-100 group-hover:opacity-100"
                      >
                        <Tag className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(v)}
                        aria-label={`${t('view.rename.aria')}: ${v.name}`}
                        disabled={isPending}
                        title="重命名"
                        className="rounded p-0.5 opacity-0 transition-opacity hover:opacity-100 focus:opacity-100 group-hover:opacity-100"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(v)}
                        aria-label={`${t('view.delete.aria')}: ${v.name}`}
                        disabled={isPending}
                        className="rounded p-0.5 opacity-0 transition-opacity hover:opacity-100 focus:opacity-100 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 3. 编辑遮罩 — inline edit form per collection. Shown when
              an edit action is requested; lives inside the dropdown
              (after 「保存当前」) so the UI stays compact. */}
          {editingId && (() => {
            const v = merged.find((x) => x.id === editingId);
            if (!v) return null;
            return (
              <div className="border-t pt-2">
                <TagEditForm
                  view={v}
                  onSave={(t) => {
                    commitEditTags(v, t);
                    setOpen(false);
                  }}
                  onCancel={cancelEditTags}
                />
              </div>
            );
          })()}

          <div className="flex items-center justify-between border-t pt-2 text-[10px] text-muted-foreground">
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
      )}
    </div>
  );
}

/**
 * URL-form helper for the active saved view. Includes `?saved=<id>`,
 * `?tag=...`, `?view=...`, `?sort=...`, and IF-23-01 `?op=...` (UC-20-01).
 * Reused by both the dropdown UI apply path and (in spirit) the page.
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

/**
 * Inline edit form for a single tag-preset's tag list + operator map.
 * Lifted out of the original `<TagsPanel>` because the dropdown only
 * needs it for one view at a time. Same UX (dup-slug warn, Enter
 * submit, mode toggle + / −) preserved verbatim.
 */
function TagEditForm({
  view,
  onSave,
  onCancel,
}: {
  view: PanelView;
  onSave: (next: { tags: RepoPreset['tags']; operators: Operators }) => void;
  onCancel: () => void;
}) {
  const [tags, setTags] = useState<RepoPreset['tags']>(() => view.tags.map((t) => ({ ...t })));
  const initialOps: Operators = view.operators ?? {};
  const [operators, setOperators] = useState<Operators>(() => ({ ...initialOps }));
  const [newDim, setNewDim] = useState<'shape' | 'modality' | 'task' | 'domain'>('shape');
  const [newSlug, setNewSlug] = useState('');
  const [dupWarn, setDupWarn] = useState(false);

  function toggleOp(dim: 'shape' | 'modality' | 'task' | 'domain') {
    setOperators((cur) => {
      const next = { ...cur };
      if (next[dim] === 'AND') delete next[dim];
      else next[dim] = 'AND';
      return next;
    });
  }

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
    <div className="space-y-2 rounded-md border border-muted-foreground/30 bg-muted/40 p-2">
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
                t.mode === 'exclude'
                  ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                  : 'bg-muted',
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
        {dupWarn && (
          <span className="text-xs text-amber-700 dark:text-amber-400">同 dim 已有此 slug</span>
        )}
      </div>

      {(['shape', 'modality', 'task', 'domain'] as const).some((d) =>
        tags.some((t) => t.dim === d && t.mode === 'include'),
      ) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
          <span>维度内:</span>
          {(['shape', 'modality', 'task', 'domain'] as const).map((dim) => {
            const hasInclude = tags.some((t) => t.dim === dim && t.mode === 'include');
            if (!hasInclude) return null;
            const op = operators[dim] ?? 'OR';
            return (
              <div key={dim} className="inline-flex rounded border border-dashed">
                <span className="self-center px-1 text-[10px]">{dim}</span>
                <button
                  type="button"
                  aria-pressed={op === 'OR'}
                  onClick={() => toggleOp(dim)}
                  className={cn(
                    'rounded-l px-1.5 py-0.5 text-[10px] focus:outline-none',
                    op === 'OR' ? 'bg-muted-foreground text-background' : 'hover:text-foreground',
                  )}
                >
                  OR
                </button>
                <button
                  type="button"
                  aria-pressed={op === 'AND'}
                  onClick={() => toggleOp(dim)}
                  className={cn(
                    'rounded-r px-1.5 py-0.5 text-[10px] focus:outline-none',
                    op === 'AND' ? 'bg-muted-foreground text-background' : 'hover:text-foreground',
                  )}
                >
                  AND
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1 text-xs">
        <button
          type="button"
          onClick={() => onSave({ tags, operators })}
          disabled={
            JSON.stringify(tags) === JSON.stringify(view.tags) &&
            JSON.stringify(operators) === JSON.stringify((view.operators ?? {}) as Operators)
          }
          className="inline-flex items-center gap-1 rounded bg-muted-foreground px-2 py-0.5 text-background hover:opacity-90 disabled:opacity-30 focus:outline-none"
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
