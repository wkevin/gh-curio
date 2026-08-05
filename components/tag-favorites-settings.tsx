'use client';

/**
 * Settings page section — global view of all tag favorites (admin
 * server-stored + browser-local combined), with bulk export / import.
 *
 * The main page's `<TagFavoritesBar>` is the quick-access surface:
 * a contextual `+ 收藏当前筛选` button and an apply / delete chip
 * strip. It does NOT host export / import (those are admin / power
 * user operations that shouldn't be buried in the main UI).
 *
 * This component is the "manage everything" surface:
 *
 *   - 全局列表 — all favorites (server + local), admin badge + rename
 *     + delete actions per row
 *   - 导出 JSON — file-save dialog with the current localStorage
 *     contents (cross-device migration)
 *   - 导入 JSON — file-open dialog; accepts the current envelope
 *     (`{ favorites: [...] }`), the legacy `{ presets: [...] }`
 *     envelope from the previous version, AND bare-array form
 *
 * Per-favorite tag editing (add / remove tag, toggle include / exclude)
 * is intentionally NOT in scope for the refactor. The chip strip +
 * "save as new" flow is the primary use case; advanced editing of an
 * existing favorite's tag list is a future polish.
 */

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Download, Star, Trash2, Upload, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/i18n/locale-client';
import {
  deleteTagFavoriteAction,
  renameTagFavoriteAction,
} from '@/server/actions/tag-favorites';
import type { TagFavorite } from '@/lib/tag-favorites-schema';
import { useLocalTagFavorites } from '@/lib/use-local-tag-favorites';

type FavoriteSource = 'admin' | 'user';
type FavoriteEntry = TagFavorite & { source: FavoriteSource };

export function TagFavoritesSettings({
  serverFavorites,
  isAdmin,
}: {
  serverFavorites: TagFavorite[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const { t } = useLocale();
  const [isPending, startTransition] = useTransition();
  const local = useLocalTagFavorites();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const [importResult, setImportResult] = useState<string | null>(null);

  const merged: FavoriteEntry[] = useMemo(() => {
    const byId = new Map<string, FavoriteEntry>();
    for (const f of local.favorites) byId.set(f.id, { ...f, source: 'user' });
    for (const f of serverFavorites) byId.set(f.id, { ...f, source: 'admin' });
    return [...byId.values()];
  }, [serverFavorites, local.favorites]);

  // Autofocus the rename input when entering rename mode.
  useEffect(() => {
    if (renaming) queueMicrotask(() => renameInputRef.current?.focus());
  }, [renaming]);

  const handleExport = () => {
    const blob = new Blob([local.exportFavorites()], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gh-curio-tag-favorites.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const { added, skipped } = local.importFavorites(await file.text());
      setImportResult(
        t('tagFavorites.import.result')
          .replace('{added}', String(added))
          .replace('{skipped}', String(skipped)),
      );
    } catch (err) {
      setImportResult(err instanceof Error ? err.message : String(err));
    }
  };

  const startRename = (favorite: FavoriteEntry) => {
    setRenaming(favorite.id);
    setRenameDraft(favorite.name);
  };

  const commitRename = (favorite: FavoriteEntry) => {
    const name = renameDraft.trim();
    setRenaming(null);
    if (!name || name === favorite.name) return;
    if (favorite.source === 'admin') {
      startTransition(async () => {
        try {
          await renameTagFavoriteAction({ id: favorite.id, name });
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.renameFavorite(favorite.id, name);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleDelete = (favorite: FavoriteEntry) => {
    if (!window.confirm(t('tagFavorites.delete.confirm'))) return;
    if (favorite.source === 'admin') {
      startTransition(async () => {
        try {
          await deleteTagFavoriteAction({ id: favorite.id });
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      local.deleteFavorite(favorite.id);
    }
  };

  return (
    <div className="space-y-4">
      {/* ── Header description ─────────────────────────────────── */}
      <p className="text-sm text-muted-foreground">
        主页面表格上方的 chip 条是快速入口,这里管理完整收藏与跨设备迁移。
        Admin 收藏同步到所有浏览器;本地收藏只保存在当前浏览器。
      </p>

      {/* ── List ───────────────────────────────────────────────── */}
      {merged.length === 0 ? (
        <p className="rounded-md border border-dashed bg-muted/30 px-3 py-6 text-center text-sm text-muted-foreground">
          {t('tagFavorites.empty')}
        </p>
      ) : (
        <ul className="divide-y rounded-md border bg-card">
          {merged.map((f) => {
            const isRenaming = renaming === f.id;
            return (
              <li
                key={f.id}
                className={cn(
                  'flex items-center gap-3 px-3 py-2 text-sm',
                  isPending && 'opacity-70',
                )}
              >
                {isRenaming ? (
                  <input
                    ref={renameInputRef}
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => commitRename(f)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename(f);
                      }
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                    className="min-w-0 flex-1 rounded border border-input bg-background px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => startRename(f)}
                    title={t('tagFavorites.rename.aria')}
                    className="min-w-0 flex-1 truncate text-left font-medium hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Star
                      aria-hidden="true"
                      className="mr-1 inline h-3 w-3 text-muted-foreground"
                    />
                    {f.name}
                  </button>
                )}
                <span className="text-[10px] text-muted-foreground">
                  {f.tags.length} tag{f.tags.length === 1 ? '' : 's'}
                </span>
                {f.source === 'admin' ? (
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {t('tagFavorites.badge.admin')}
                  </span>
                ) : (
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {t('tagFavorites.badge.user')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(f)}
                  disabled={isPending}
                  aria-label={`${t('tagFavorites.delete.aria')} ${f.name}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-red-50 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3 w-3" />
                  删除
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* ── Import result toast (auto-clears on next action) ──── */}
      {importResult && (
        <p
          role="status"
          className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
        >
          {importResult}
        </p>
      )}

      {/* ── Footer — export / import ────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4 text-xs">
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 font-medium hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Download className="h-3.5 w-3.5" />
          {t('tagFavorites.export')}
        </button>
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 font-medium hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Upload className="h-3.5 w-3.5" />
          {t('tagFavorites.import')}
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
        <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted-foreground">
          <Check className="h-3 w-3" />
          导入兼容旧版 (tag-presets / views) JSON
        </span>
      </div>

      {/* ── Hidden close-X for the import result toast (hover-only) */}
      {importResult && (
        <button
          type="button"
          onClick={() => setImportResult(null)}
          aria-label="关闭提示"
          className="absolute top-2 right-2 hidden rounded p-1 text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
