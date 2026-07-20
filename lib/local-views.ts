import { useCallback, useEffect, useState } from 'react';
import { SavedViewSchema, type SavedView } from './view-schema';

/**
 * IF-04-13 — browser-local saved views (user-owned, client-side only).
 *
 * The client twin of `lib/view-store.ts` (IF-04-05, server-stored admin
 * views). These live in `localStorage` under a single key and never touch
 * the server — they're personal to the browser. UC-05-04 renders both
 * sources in the same `<ViewsPanel>`, deduping by id, so both stores share
 * the exact same `SavedView` shape via `lib/view-schema.ts`.
 *
 * Design rules:
 *   - SSR-safe: every entry point early-returns when `window` is undefined
 *     so importing this from a server component (or during SSR) is inert.
 *   - Corruption-tolerant: a malformed / unparseable / schema-invalid
 *     localStorage value degrades to `[]` rather than throwing — a bad
 *     local value must never white-screen the list page. (Contrast with
 *     view-store, which throws on a corrupt server file so a typo is
 *     visible; here the user can't see or fix the JSON, so we self-heal.)
 *   - Whole-file semantics: like view-store, every read/write touches the
 *     entire array; there's no per-view key.
 */

export const LOCAL_VIEWS_KEY = 'curio.views.local';

// ────────────────────────────────────────────────────────────────────────────
// Pure storage helpers
// ────────────────────────────────────────────────────────────────────────────

function hasWindow(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

/**
 * Read all local views. SSR / unavailable storage / corrupt data all yield
 * `[]`. Each entry is validated individually so one bad view doesn't discard
 * the rest (mirrors the "skip + warn one file" tolerance of IF-01-05).
 */
export function readLocalViews(): SavedView[] {
  if (!hasWindow()) return [];
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(LOCAL_VIEWS_KEY);
  } catch {
    // Storage access can throw (Safari private mode, disabled cookies).
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  // Accept either the bare array or a `{ views: [...] }` envelope so a value
  // copied from an exported views.json also loads.
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { views?: unknown }).views)
      ? (parsed as { views: unknown[] }).views
      : null;
  if (!arr) return [];

  const out: SavedView[] = [];
  for (const item of arr) {
    const result = SavedViewSchema.safeParse(item);
    if (result.success) out.push(result.data);
  }
  return out;
}

/**
 * Persist the full views array. No-op (returns false) when storage is
 * unavailable or throws (quota exceeded) so callers can surface a hint
 * without crashing.
 */
export function writeLocalViews(views: SavedView[]): boolean {
  if (!hasWindow()) return false;
  try {
    window.localStorage.setItem(LOCAL_VIEWS_KEY, JSON.stringify(views));
    return true;
  } catch {
    return false;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Pure mutators (return the next array; do not persist)
// ────────────────────────────────────────────────────────────────────────────

export function addLocalView(current: SavedView[], view: SavedView): SavedView[] {
  if (current.some((v) => v.id === view.id)) {
    throw new Error(`View id collision: ${view.id}`);
  }
  if (current.some((v) => v.name === view.name)) {
    throw new Error(`View name already exists: ${view.name}`);
  }
  return [...current, view];
}

export function deleteLocalView(current: SavedView[], id: string): SavedView[] {
  return current.filter((v) => v.id !== id);
}

export function renameLocalView(current: SavedView[], id: string, name: string): SavedView[] {
  const idx = current.findIndex((v) => v.id === id);
  if (idx === -1) throw new Error(`View not found: ${id}`);
  if (current.some((v) => v.id !== id && v.name === name)) {
    throw new Error(`View name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...next[idx], name };
  return next;
}

// ────────────────────────────────────────────────────────────────────────────
// React hook
// ────────────────────────────────────────────────────────────────────────────

export interface UseLocalViews {
  /** Local views. `[]` on the server render and until the client effect runs. */
  views: SavedView[];
  /** True once the client has hydrated from localStorage (avoids flash-of-empty). */
  hydrated: boolean;
  addView: (view: SavedView) => void;
  deleteView: (id: string) => void;
  renameView: (id: string, name: string) => void;
}

/**
 * React-friendly view over local views. Starts empty (SSR-safe) and fills
 * from localStorage in a client effect so the server and first client render
 * agree — no hydration mismatch. Cross-tab edits sync via the `storage` event.
 */
export function useLocalViews(): UseLocalViews {
  const [views, setViews] = useState<SavedView[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setViews(readLocalViews());
    setHydrated(true);

    // Keep other tabs in sync — `storage` fires in OTHER tabs on write.
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_VIEWS_KEY) setViews(readLocalViews());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const addView = useCallback(
    (view: SavedView) => setViews((cur) => {
      const next = addLocalView(cur, view);
      writeLocalViews(next);
      return next;
    }),
    [],
  );

  const deleteView = useCallback(
    (id: string) => setViews((cur) => {
      const next = deleteLocalView(cur, id);
      writeLocalViews(next);
      return next;
    }),
    [],
  );

  const renameView = useCallback(
    (id: string, name: string) => setViews((cur) => {
      const next = renameLocalView(cur, id, name);
      writeLocalViews(next);
      return next;
    }),
    [],
  );

  return { views, hydrated, addView, deleteView, renameView };
}
