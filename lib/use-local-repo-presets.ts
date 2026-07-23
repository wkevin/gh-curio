'use client';

/**
 * Client-side React hook over `lib/local-repo-presets.ts` storage helpers.
 *
 * Why a separate file: the storage layer is mixed — pure functions
 * (readLocalRepoPresets / writeLocalRepoPresets / mutators) need to be
 * importable from server components and from `lib/repo-presets-store.ts`,
 * but the React hook imports `useState` / `useEffect` which forces the
 * whole module to be marked `"use client"`. That would break the SSR-safe
 * imports in `lib/repo-presets-store.ts` (which is called from
 * `app/page.tsx`, an RSC). Splitting the hook out keeps the pure module
 * server-safe and the hook client-only.
 *
 * The hook itself delegates to the same pure helpers (readLocalRepoPresets,
 * addLocalRepoPreset, etc.) so the storage contract is unchanged.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  addLocalRepoPreset,
  deleteLocalRepoPreset,
  exportLocalRepoPresets,
  importLocalRepoPresets,
  readLocalRepoPresets,
  renameLocalRepoPreset,
  reorderLocalRepoPresets,
  setLocalRepoPresetRepos,
  writeLocalRepoPresets,
  LEGACY_LOCAL_REPO_PRESETS_KEY,
  type RepoPreset,
} from './local-repo-presets';

export interface UseLocalRepoPresets {
  /** Local presets. `[]` on the server render and until hydration. */
  collections: RepoPreset[];
  /** True once the client has hydrated from localStorage. */
  hydrated: boolean;
  addPreset: (collection: RepoPreset) => void;
  deletePreset: (id: string) => void;
  renamePreset: (id: string, name: string) => void;
  setPresetRepos: (id: string, repoSlugs: string[]) => void;
  reorderPresets: (orderedIds: string[]) => void;
  exportPresets: () => string;
  importPresets: (json: string) => { added: number; skipped: number };
}

/**
 * React-friendly view over local repo presets. Starts empty (SSR-safe) and
 * fills from localStorage in a client effect so the server and first
 * client render agree — no hydration mismatch. Cross-tab edits sync via
 * the `storage` event.
 */
export function useLocalRepoPresets(): UseLocalRepoPresets {
  const [collections, setCollections] = useState<RepoPreset[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setCollections(readLocalRepoPresets());
    setHydrated(true);

    const onStorage = (e: StorageEvent) => {
      // UC-17-01 — listen on both new key + legacy key (a different
      // tab might still write the old name).
      if (e.key === LEGACY_LOCAL_REPO_PRESETS_KEY) {
        setCollections(readLocalRepoPresets());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const addPreset = useCallback(
    (collection: RepoPreset) =>
      setCollections((cur) => {
        const next = addLocalRepoPreset(cur, collection);
        writeLocalRepoPresets(next);
        return next;
      }),
    [],
  );

  const deletePreset = useCallback(
    (id: string) =>
      setCollections((cur) => {
        const next = deleteLocalRepoPreset(cur, id);
        writeLocalRepoPresets(next);
        return next;
      }),
    [],
  );

  const renamePreset = useCallback(
    (id: string, name: string) =>
      setCollections((cur) => {
        const next = renameLocalRepoPreset(cur, id, name);
        writeLocalRepoPresets(next);
        return next;
      }),
    [],
  );

  const setPresetRepos = useCallback(
    (id: string, repoSlugs: string[]) =>
      setCollections((cur) => {
        const next = setLocalRepoPresetRepos(cur, id, repoSlugs);
        writeLocalRepoPresets(next);
        return next;
      }),
    [],
  );

  const reorderPresets = useCallback(
    (orderedIds: string[]) =>
      setCollections((cur) => {
        const next = reorderLocalRepoPresets(cur, orderedIds);
        writeLocalRepoPresets(next);
        return next;
      }),
    [],
  );

  const exportPresets = useCallback(() => exportLocalRepoPresets(), []);

  const importPresets = useCallback((json: string) => {
    const result = importLocalRepoPresets(json);
    setCollections(readLocalRepoPresets());
    return result;
  }, []);

  return {
    collections,
    hydrated,
    addPreset,
    deletePreset,
    renamePreset,
    setPresetRepos,
    reorderPresets,
    exportPresets,
    importPresets,
  };
}
