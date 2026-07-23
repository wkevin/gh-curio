'use client';

/**
 * UC-17-01 — sidebar "我的仓库集合" panel.
 *
 * Reads user-local collections (IF-20-01 `useLocalCollections`) and exposes:
 *   - tile per collection (click → apply `?collection=<id>` URL)
 *   - "×" chip when a collection is active (clear `?collection=`)
 *
 * Kept minimal in v1: full CRUD + multi-select add-from-list is tracked
 * under separate polish items; this MVP delivers the orthogonal URL-only
 * behaviour so the `?saved=X&collection=Y`叠加 pattern is observable.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Inbox, X } from 'lucide-react';
import { useLocalCollections } from '@/lib/use-local-collections';
import { type Collection } from '@/lib/local-collections';

export function RepoCollectionsPanel({ activeId }: { activeId: string | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { collections, hydrated } = useLocalCollections();

  // Avoid hydration mismatch: render placeholder until client effect runs.
  if (!hydrated) {
    return (
      <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        我的仓库集合
      </div>
    );
  }

  if (collections.length === 0 && !activeId) {
    return (
      <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        我的仓库集合(空)
      </div>
    );
  }

  const apply = (id: string) => {
    const params = new URLSearchParams(sp.toString());
    params.set('collection', id);
    router.push(`/?${params.toString()}`);
  };

  const clear = () => {
    const params = new URLSearchParams(sp.toString());
    params.delete('collection');
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : '/');
  };

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 px-3 py-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">我的仓库集合</span>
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
      </div>
      <div className="flex flex-wrap gap-1">
        {collections.map((c) => (
          <CollectionTile
            key={c.id}
            collection={c}
            active={c.id === activeId}
            onApply={apply}
          />
        ))}
      </div>
    </div>
  );
}

function CollectionTile({
  collection,
  active,
  onApply,
}: {
  collection: Collection;
  active: boolean;
  onApply: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onApply(collection.id)}
      title={`应用集合 ${collection.name}(N=${collection.repoSlugs.length})`}
      className={
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors ' +
        (active
          ? 'border-transparent bg-foreground/90 text-background'
          : 'border-border bg-card text-foreground hover:bg-muted')
      }
    >
      <Inbox className="h-3 w-3" />
      {collection.name}
      <span className="rounded bg-background/20 px-1 text-[10px] leading-none opacity-70">
        {collection.repoSlugs.length}
      </span>
    </button>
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
    setResolved(match ? match.repoSlugs : null);
  }, [id, collections, hydrated]);
  return resolved;
}
