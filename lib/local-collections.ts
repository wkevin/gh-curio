import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';

/**
 * IF-20-01 — browser-local repo collections (user-owned, client-side only).
 *
 * The client twin of a not-yet-written server collection store (mirroring
 * the IF-04-13 / IF-04-05 pattern). Repo collections are an explicit list
 * of N repo slugs the user has manually curated; they sit **orthogonal** to
 * the tag-collection / saved-view concept (UC-05-04) — a collection doesn't
 * capture filter state, and a tag collection doesn't capture an explicit
 * instance list.
 *
 * Design rules (mirror IF-04-13):
 *   - SSR-safe: every entry point early-returns when `window` is undefined
 *     so importing this from a server component (or during SSR) is inert.
 *   - Corruption-tolerant: malformed / unparseable / schema-invalid
 *     localStorage yields `[]` rather than throwing — a bad local value
 *     must never white-screen the list page.
 *   - Whole-file semantics: every read/write touches the entire array; no
 *     per-collection key.
 */

export const LOCAL_COLLECTIONS_KEY = 'curio.collections.local';

/** Repo collection schema — explicit slug list (not derived from filters). */
export const CollectionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  repoSlugs: z.array(z.string().min(1)),
  createdAt: z.number().int(),
});

export const CollectionsFileSchema = z.object({
  collections: z.array(CollectionSchema),
});

export type Collection = z.infer<typeof CollectionSchema>;

// ────────────────────────────────────────────────────────────────────────────
// Pure storage helpers
// ────────────────────────────────────────────────────────────────────────────

function hasWindow(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

/**
 * Read all local collections. SSR / unavailable storage / corrupt data all
 * yield `[]`. Each entry validated individually so one bad row doesn't discard
 * the rest.
 */
export function readLocalCollections(): Collection[] {
  if (!hasWindow()) return [];
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(LOCAL_COLLECTIONS_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  // Accept either a bare array or a `{ collections: [...] }` envelope so an
  // exported file also loads.
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { collections?: unknown }).collections)
      ? (parsed as { collections: unknown[] }).collections
      : null;
  if (!arr) return [];

  const out: Collection[] = [];
  for (const item of arr) {
    const result = CollectionSchema.safeParse(item);
    if (result.success) out.push(result.data);
  }
  return out;
}

/**
 * Persist the full collections array. No-op (returns false) when storage is
 * unavailable or throws (quota exceeded).
 */
export function writeLocalCollections(collections: Collection[]): boolean {
  if (!hasWindow()) return false;
  try {
    window.localStorage.setItem(LOCAL_COLLECTIONS_KEY, JSON.stringify(collections));
    return true;
  } catch {
    return false;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Pure mutators (return the next array; do not persist)
// ────────────────────────────────────────────────────────────────────────────

export function addLocalCollection(
  current: Collection[],
  collection: Collection,
): Collection[] {
  if (current.some((c) => c.id === collection.id)) {
    throw new Error(`Collection id collision: ${collection.id}`);
  }
  if (current.some((c) => c.name === collection.name)) {
    throw new Error(`Collection name already exists: ${collection.name}`);
  }
  return [...current, collection];
}

export function deleteLocalCollection(
  current: Collection[],
  id: string,
): Collection[] {
  return current.filter((c) => c.id !== id);
}

export function renameLocalCollection(
  current: Collection[],
  id: string,
  name: string,
): Collection[] {
  const idx = current.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error(`Collection not found: ${id}`);
  if (current.some((c) => c.id !== id && c.name === name)) {
    throw new Error(`Collection name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...next[idx], name };
  return next;
}

export function setLocalCollectionRepos(
  current: Collection[],
  id: string,
  repoSlugs: string[],
): Collection[] {
  const idx = current.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error(`Collection not found: ${id}`);
  // De-dupe + stable order.
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const s of repoSlugs) {
    if (!seen.has(s)) {
      seen.add(s);
      deduped.push(s);
    }
  }
  const next = current.slice();
  next[idx] = { ...next[idx], repoSlugs: deduped };
  return next;
}

/**
 * Reorder `current` to match `orderedIds`. Ids not in `current` are
 * ignored; missing ids keep relative order and are appended. Mirrors
 * IF-04-13 `reorderLocalViews`.
 */
export function reorderLocalCollections(
  current: Collection[],
  orderedIds: string[],
): Collection[] {
  const byId = new Map(current.map((c) => [c.id, c]));
  const out: Collection[] = [];
  for (const id of orderedIds) {
    const c = byId.get(id);
    if (c) {
      out.push(c);
      byId.delete(id);
    }
  }
  for (const c of current) if (byId.has(c.id)) out.push(c);
  return out;
}

// ────────────────────────────────────────────────────────────────────────────
// Export / import — cross-device migration
// ────────────────────────────────────────────────────────────────────────────

export function exportLocalCollections(): string {
  return JSON.stringify({ collections: readLocalCollections() }, null, 2);
}

export function importLocalCollections(json: string): {
  added: number;
  skipped: number;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('导入失败:不是合法的 JSON');
  }
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { collections?: unknown[] }).collections)
      ? (parsed as { collections: unknown[] }).collections
      : null;
  if (!arr) throw new Error('导入失败:格式应为集合数组或 { collections: [...] }');

  const current = readLocalCollections();
  const ids = new Set(current.map((c) => c.id));
  const names = new Set(current.map((c) => c.name));
  const next = current.slice();
  let added = 0;
  let skipped = 0;
  for (const item of arr) {
    const result = CollectionSchema.safeParse(item);
    if (!result.success || ids.has(result.data.id) || names.has(result.data.name)) {
      skipped += 1;
      continue;
    }
    next.push(result.data);
    ids.add(result.data.id);
    names.add(result.data.name);
    added += 1;
  }
  writeLocalCollections(next);
  return { added, skipped };
}

// ────────────────────────────────────────────────────────────────────────────
// React hook
// ────────────────────────────────────────────────────────────────────────────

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
    () => JSON.stringify({ collections: readLocalCollections() }, null, 2),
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
