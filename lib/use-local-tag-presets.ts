'use client';

/**
 * IF-04-13 — browser-local tag presets (user-owned, client-side only).
 *
 * The client twin of `lib/tag-presets-store.ts` (IF-04-05,
 * server-stored admin presets). These live in `localStorage` under
 * a single key and never touch the server — they're personal to
 * the browser. UC-05-04 renders both sources in the same
 * `<TagsPanel>`, deduping by id, so both stores share the exact
 * same `RepoPreset` shape via `lib/tag-presets-schema.ts`.
 *
 * Design rules (mirror IF-04-13):
 *   - SSR-safe: every entry point early-returns when `window` is undefined
 *     so importing this from a server component (or during SSR) is inert.
 *   - Corruption-tolerant: malformed / unparseable / schema-invalid
 *     localStorage yields `[]` rather than throwing — a bad local
 *     value must never white-screen the list page.
 *   - Whole-file semantics: every read/write touches the entire array;
 *     no per-preset key.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  addLocalTagPreset,
  deleteLocalTagPreset,
  exportLocalTagPresets,
  importLocalTagPresets,
  readLocalTagPresets,
  renameLocalTagPreset,
  reorderLocalTagPresets,
  setLocalTagPresetOperators,
  setLocalTagPresetTags,
  writeLocalTagPresets,
  LEGACY_LOCAL_TAG_PRESETS_KEY,
  type RepoPreset,
} from './local-tag-presets';

export interface UseLocalTagPresets {
  presets: RepoPreset[];
  hydrated: boolean;
  addPreset: (preset: RepoPreset) => void;
  deletePreset: (id: string) => void;
  renamePreset: (id: string, name: string) => void;
  setPresetTags: (id: string, tags: RepoPreset['tags']) => void;
  /** IF-23-01 / UC-20-01 — set the per-dim include operator map. */
  setPresetOps: (id: string, operators: RepoPreset['operators']) => void;
  reorderPresets: (orderedIds: string[]) => void;
  exportPresets: () => string;
  importPresets: (json: string) => { added: number; skipped: number };
}

export function useLocalTagPresets(): UseLocalTagPresets {
  const [presets, setPresets] = useState<RepoPreset[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setPresets(readLocalTagPresets());
    setHydrated(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key === LEGACY_LOCAL_TAG_PRESETS_KEY) {
        setPresets(readLocalTagPresets());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const addPreset = useCallback(
    (preset: RepoPreset) =>
      setPresets((cur) => {
        const next = addLocalTagPreset(cur, preset);
        writeLocalTagPresets(next);
        return next;
      }),
    [],
  );
  const deletePreset = useCallback(
    (id: string) =>
      setPresets((cur) => {
        const next = deleteLocalTagPreset(cur, id);
        writeLocalTagPresets(next);
        return next;
      }),
    [],
  );
  const renamePreset = useCallback(
    (id: string, name: string) =>
      setPresets((cur) => {
        const next = renameLocalTagPreset(cur, id, name);
        writeLocalTagPresets(next);
        return next;
      }),
    [],
  );
  const setPresetTags = useCallback(
    (id: string, tags: RepoPreset['tags']) =>
      setPresets((cur) => {
        const next = setLocalTagPresetTags(cur, id, tags);
        writeLocalTagPresets(next);
        return next;
      }),
    [],
  );
  const setPresetOps = useCallback(
    (id: string, operators: RepoPreset['operators']) =>
      setPresets((cur) => {
        const next = setLocalTagPresetOperators(cur, id, operators);
        writeLocalTagPresets(next);
        return next;
      }),
    [],
  );
  const reorderPresets = useCallback(
    (orderedIds: string[]) =>
      setPresets((cur) => {
        const next = reorderLocalTagPresets(cur, orderedIds);
        writeLocalTagPresets(next);
        return next;
      }),
    [],
  );
  const exportPresets = useCallback(() => exportLocalTagPresets(), []);
  const importPresets = useCallback((json: string) => {
    const result = importLocalTagPresets(json);
    setPresets(readLocalTagPresets());
    return result;
  }, []);

  return {
    presets,
    hydrated,
    addPreset,
    deletePreset,
    renamePreset,
    setPresetTags,
    setPresetOps,
    reorderPresets,
    exportPresets,
    importPresets,
  };
}
