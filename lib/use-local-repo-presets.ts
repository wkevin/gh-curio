'use client';

/**
 * Client-side React hook over `lib/local-collections.ts` storage helpers.
 *
 * Why a separate file: the storage layer is mixed — pure functions
 * (readLocalCollections / writeLocalCollections / mutators) need to be
 * importable from server components and from `lib/collection-store.ts`,
 * but the React hook imports `useState` / `useEffect` which forces the
 * whole module to be marked `"use client"`. That would break the SSR-safe
 * imports in `lib/collection-store.ts` (which is called from `app/page.tsx`,
 * an RSC). Splitting the hook out keeps the pure module server-safe and
 * the hook client-only.
 *
 * The hook itself is identical to the previous in-file implementation; it
 * delegates to the same pure helpers (`readLocalCollections`,
 * `addLocalCollection`, etc.) so the storage contract is unchanged.
 */
import { useCallback, useEffect, useState } from 'react';
import { type Collection } from './local-repo-presets';
import {
  addLocalCollection,
  deleteLocalCollection,
  exportLocalCollections,
  importLocalCollections,
  LOCAL_COLLECTIONS_KEY,
  readLocalCollections,
  renameLocalCollection,
  reorderLocalCollections,
  setLocalCollectionRepos,
  writeLocalCollections,
} from './local-repo-presets';

export interface UseLocalCollections {
  /** Local collections. `[]` on the server render and until hydration. */
  collections: Collection[];
  /** True once the client has hydrated from localStorage. */
  hydrated: boolean;
  addCollection: (collection: Collection) => void;
  deleteCollection: (id: string) => void;
  renameCollection: (id: string, name: string) => void;
  setCollectionRepos: (id: string, repoSlugs: string[]) => void;
  reorderCollections: (orderedIds: string[]) => void;
  exportCollections: () => string;
  importCollections: (json: string) => { added: number; skipped: number };
}

/**
 * React-friendly view over local collections. Starts empty (SSR-safe) and
 * fills from localStorage in a client effect so the server and first client
 * render agree — no hydration mismatch. Cross-tab edits sync via the
 * `storage` event.
 */
export function useLocalCollections(): UseLocalCollections {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setCollections(readLocalCollections());
    setHydrated(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_COLLECTIONS_KEY) setCollections(readLocalCollections());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const addCollection = useCallback(
    (collection: Collection) =>
      setCollections((cur) => {
        const next = addLocalCollection(cur, collection);
        writeLocalCollections(next);
        return next;
      }),
    [],
  );

  const deleteCollection = useCallback(
    (id: string) =>
      setCollections((cur) => {
        const next = deleteLocalCollection(cur, id);
        writeLocalCollections(next);
        return next;
      }),
    [],
  );

  const renameCollection = useCallback(
    (id: string, name: string) =>
      setCollections((cur) => {
        const next = renameLocalCollection(cur, id, name);
        writeLocalCollections(next);
        return next;
      }),
    [],
  );

  const setCollectionRepos = useCallback(
    (id: string, repoSlugs: string[]) =>
      setCollections((cur) => {
        const next = setLocalCollectionRepos(cur, id, repoSlugs);
        writeLocalCollections(next);
        return next;
      }),
    [],
  );

  const reorderCollections = useCallback(
    (orderedIds: string[]) =>
      setCollections((cur) => {
        const next = reorderLocalCollections(cur, orderedIds);
        writeLocalCollections(next);
        return next;
      }),
    [],
  );

  const exportCollections = useCallback(
    () => exportLocalCollections(),
    [],
  );

  const importCollections = useCallback((json: string) => {
    const result = importLocalCollections(json);
    setCollections(readLocalCollections());
    return result;
  }, []);

  return {
    collections,
    hydrated,
    addCollection,
    deleteCollection,
    renameCollection,
    setCollectionRepos,
    reorderCollections,
    exportCollections,
    importCollections,
  };
}
