'use client';

/**
 * Browser-local tag favorites (user-owned, client-side only).
 *
 * The client twin of `lib/tag-favorites-store.ts` (server-stored admin
 * favorites). Wraps the pure helpers in `lib/local-tag-favorites.ts`
 * with a small React hook so client components can read / mutate the
 * localStorage-backed list without re-implementing hydration +
 * persistence wiring.
 *
 * Design rules (mirror the previous `useLocalTagPresets`):
 *   - SSR-safe: starts with empty `presets`, hydrates from
 *     `localStorage` inside `useEffect` so server-rendered output is
 *     never `undefined`-shaped.
 *   - Corruption-tolerant: corruption is handled inside the storage
 *     helpers — this hook just delegates.
 *   - `storage` event listener refreshes the list when the user
 *     mutates localStorage in another tab.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  addLocalTagFavorite,
  deleteLocalTagFavorite,
  exportLocalTagFavorites,
  importLocalTagFavorites,
  readLocalTagFavorites,
  renameLocalTagFavorite,
  reorderLocalTagFavorites,
  setLocalTagFavoriteOperators,
  setLocalTagFavoriteTags,
  writeLocalTagFavorites,
  READ_KEYS,
  type TagFavorite,
} from './local-tag-favorites';

export interface UseLocalTagFavorites {
  favorites: TagFavorite[];
  hydrated: boolean;
  addFavorite: (favorite: TagFavorite) => void;
  deleteFavorite: (id: string) => void;
  renameFavorite: (id: string, name: string) => void;
  setFavoriteTags: (id: string, tags: TagFavorite['tags']) => void;
  /** Set the per-dim include operator map. */
  setFavoriteOps: (id: string, operators: TagFavorite['operators']) => void;
  reorderFavorites: (orderedIds: string[]) => void;
  exportFavorites: () => string;
  importFavorites: (json: string) => { added: number; skipped: number };
}

export function useLocalTagFavorites(): UseLocalTagFavorites {
  const [favorites, setFavorites] = useState<TagFavorite[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setFavorites(readLocalTagFavorites());
    setHydrated(true);

    const onStorage = (e: StorageEvent) => {
      // Any of the legacy/new keys being mutated in another tab should
      // trigger a re-read. The read helpers walk the priority chain
      // themselves, so we don't need to filter on `e.key`.
      if (e.key !== null && !READ_KEYS.includes(e.key)) return;
      setFavorites(readLocalTagFavorites());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const addFavorite = useCallback(
    (favorite: TagFavorite) =>
      setFavorites((cur) => {
        const next = addLocalTagFavorite(cur, favorite);
        writeLocalTagFavorites(next);
        return next;
      }),
    [],
  );
  const deleteFavorite = useCallback(
    (id: string) =>
      setFavorites((cur) => {
        const next = deleteLocalTagFavorite(cur, id);
        writeLocalTagFavorites(next);
        return next;
      }),
    [],
  );
  const renameFavorite = useCallback(
    (id: string, name: string) =>
      setFavorites((cur) => {
        const next = renameLocalTagFavorite(cur, id, name);
        writeLocalTagFavorites(next);
        return next;
      }),
    [],
  );
  const setFavoriteTags = useCallback(
    (id: string, tags: TagFavorite['tags']) =>
      setFavorites((cur) => {
        const next = setLocalTagFavoriteTags(cur, id, tags);
        writeLocalTagFavorites(next);
        return next;
      }),
    [],
  );
  const setFavoriteOps = useCallback(
    (id: string, operators: TagFavorite['operators']) =>
      setFavorites((cur) => {
        const next = setLocalTagFavoriteOperators(cur, id, operators);
        writeLocalTagFavorites(next);
        return next;
      }),
    [],
  );
  const reorderFavorites = useCallback(
    (orderedIds: string[]) =>
      setFavorites((cur) => {
        const next = reorderLocalTagFavorites(cur, orderedIds);
        writeLocalTagFavorites(next);
        return next;
      }),
    [],
  );
  const exportFavorites = useCallback(() => exportLocalTagFavorites(), []);
  const importFavorites = useCallback((json: string) => {
    const result = importLocalTagFavorites(json);
    setFavorites(readLocalTagFavorites());
    return result;
  }, []);

  return {
    favorites,
    hydrated,
    addFavorite,
    deleteFavorite,
    renameFavorite,
    setFavoriteTags,
    setFavoriteOps,
    reorderFavorites,
    exportFavorites,
    importFavorites,
  };
}
