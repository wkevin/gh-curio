'use client';

/**
 * UC-17-01 — sidebar "我的仓库集" panel.
 *
 * Reads user-local collections (IF-20-01 `useLocalCollections`) and exposes:
 *   - tile per collection (click → apply `?collection=<id>` URL)
 *   - "×" chip when a collection is active (clear `?collection=`)
 *   - "+" button → inline name form → create empty collection + auto-apply
 *   - per-tile × delete + 双击 rename (inline form)
 *
 * Kept minimal in v1: multi-select add-from-list is tracked under separate
 * polish items; this MVP delivers create / apply / clear / delete / rename
 * so the `?saved=X&collection=Y` 叠加 pattern + daily CRUD is observable.
 */
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, Inbox, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useLocalCollections } from '@/lib/use-local-repo-presets';
import { addLocalCollection, type Collection } from '@/lib/local-repo-presets';

export function RepoCollectionsPanel({ activeId }: { activeId: string | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { collections, hydrated, addCollection, deleteCollection, renameCollection } =
    useLocalCollections();
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Avoid hydration mismatch: render placeholder until client effect runs.
  if (!hydrated) {
    return (
      <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        我的仓库集
      </div>
    );
  }

  function apply(id: string) {
    const params = new URLSearchParams(sp.toString());
    params.set('collection', id);
    router.push(`/?${params.toString()}`);
  }

  function clear() {
    const params = new URLSearchParams(sp.toString());
    params.delete('collection');
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : '/');
  }

  function startCreate() {
    setCreating(true);
    setDraftName('');
  }

  function cancelCreate() {
    setCreating(false);
    setDraftName('');
  }

  function commitCreate() {
    const name = draftName.trim();
    if (!name) return;
    // Collision check against existing names.
    if (collections.some((c) => c.name === name)) {
      window.alert(`集合名「${name}」已存在`);
      return;
    }
    const id = crypto.randomUUID();
    const newCollection: Collection = {
      id,
      name,
      repoSlugs: [],
      createdAt: Date.now(),
    };
    try {
      addCollection(newCollection);
    } catch (e) {
      window.alert((e as Error).message);
      return;
    }
    setCreating(false);
    setDraftName('');
    // Auto-apply the new collection so the user sees the empty filter context.
    apply(id);
  }

  function startRename(c: Collection) {
    setRenamingId(c.id);
    setRenameDraft(c.name);
  }

  function commitRename(c: Collection) {
    const next = renameDraft.trim();
    setRenamingId(null);
    if (!next || next === c.name) return;
    try {
      renameCollection(c.id, next);
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  function doDelete(c: Collection) {
    if (!window.confirm(`删除集合「${c.name}」?`)) return;
    deleteCollection(c.id);
    if (activeId === c.id) clear();
  }

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 px-3 py-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">我的仓库集</span>
        <div className="flex items-center gap-1">
          {activeId && (
            <button
              type="button"
              onClick={clear}
              className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground hover:text-foreground focus:outline-none"
              title="清除当前 active 集合"
            >
              <X className="h-3 w-3" />
              清除
            </button>
          )}
          {!creating && (
            <button
              type="button"
              onClick={startCreate}
              className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground hover:text-foreground focus:outline-none"
              title="新建集合"
              aria-label="新建集合"
            >
              <Plus className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {creating && (
        <div className="flex items-center gap-1">
          <input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitCreate();
              if (e.key === 'Escape') cancelCreate();
            }}
            placeholder="集合名"
            className="flex-1 rounded border border-input bg-background px-2 py-0.5 text-xs focus:outline-none"
          />
          <button
            type="button"
            onClick={commitCreate}
            disabled={!draftName.trim()}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30 focus:outline-none"
            title="确认"
            aria-label="确认创建"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={cancelCreate}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none"
            title="取消"
            aria-label="取消创建"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {collections.length === 0 && !creating ? (
        <p className="text-xs text-muted-foreground">
          暂无仓库集;点 + 新建。可用 export/import JSON 跨设备迁移;详情页
          多选 repo 加减为后续 polish 项。
        </p>
      ) : (
        <div className="flex flex-wrap gap-1">
          {collections.map((c) =>
            renamingId === c.id ? (
              <RenameForm
                key={c.id}
                draft={renameDraft}
                onChange={setRenameDraft}
                onCommit={() => commitRename(c)}
                onCancel={() => setRenamingId(null)}
              />
            ) : (
              <CollectionTile
                key={c.id}
                collection={c}
                active={c.id === activeId}
                onApply={apply}
                onRename={() => startRename(c)}
                onDelete={() => doDelete(c)}
              />
            ),
          )}
        </div>
      )}
    </div>
  );
}

function RenameForm({
  draft,
  onChange,
  onCommit,
  onCancel,
}: {
  draft: string;
  onChange: (v: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      <input
        autoFocus
        value={draft}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onCommit();
          if (e.key === 'Escape') onCancel();
        }}
        className="w-32 rounded border border-input bg-background px-2 py-0.5 text-xs focus:outline-none"
      />
      <button
        type="button"
        onClick={onCommit}
        className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none"
        aria-label="确认重命名"
      >
        <Check className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none"
        aria-label="取消重命名"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

function CollectionTile({
  collection,
  active,
  onApply,
  onRename,
  onDelete,
}: {
  collection: Collection;
  active: boolean;
  onApply: (id: string) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <span
      className={
        'group inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors ' +
        (active
          ? 'border-transparent bg-foreground/90 text-background'
          : 'border-border bg-card text-foreground hover:bg-muted')
      }
    >
      <button
        type="button"
        onClick={() => onApply(collection.id)}
        title={`应用集合 ${collection.name}(N=${collection.repoSlugs.length})`}
        className="inline-flex items-center gap-1 focus:outline-none"
      >
        <Inbox className="h-3 w-3" />
        {collection.name}
        <span className="rounded bg-background/20 px-1 text-[10px] leading-none opacity-70">
          {collection.repoSlugs.length}
        </span>
      </button>
      <button
        type="button"
        onClick={onRename}
        aria-label={`重命名 ${collection.name}`}
        className="ml-0.5 rounded-sm p-0.5 opacity-0 transition-opacity group-hover:opacity-60 hover:opacity-100 focus:opacity-100"
      >
        <Pencil className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`删除 ${collection.name}`}
        className="rounded-sm p-0.5 opacity-0 transition-opacity group-hover:opacity-60 hover:opacity-100 focus:opacity-100"
      >
        <Trash2 className="h-3 w-3" />
      </button>
    </span>
  );
}

/**
 * Convenience hook — list page resolves the `?collection=<id>` slug set.
 * Returns null when no / unknown collection id (treated as "no filter").
 */
export function useActiveCollectionRepoSlugs(): string[] | null {
  const sp = useSearchParams();
  const id = sp.get('collection');
  const { collections, hydrated } = useLocalCollections();
  const [resolved, setResolved] = useState<string[] | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    if (!id) {
      setResolved(null);
      return;
    }
    const match = collections.find((c) => c.id === id);
    // Explicit cast: Collection.repoSlugs is string[]; TS was
    // narrowing `setResolved` to `Dispatch<SetStateAction<string | null>>`
    // because the first call passed a string, but the state type is wider.
    setResolved(match ? (match.repoSlugs as string[]) : null);
  }, [id, collections, hydrated]);
  return resolved;
}
