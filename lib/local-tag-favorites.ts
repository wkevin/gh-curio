import { TagFavoriteSchema, type TagFavorite } from './tag-favorites-schema';
export { TagFavoriteSchema, type TagFavorite };

/**
 * Browser-local tag favorites (user-owned, client-side only).
 *
 * The client twin of `lib/tag-favorites-store.ts` (server-stored admin
 * favorites). These live in `localStorage` under a single key and never
 * touch the server — they're personal to the browser. The
 * `<TagFavoritesBar>` / `<TagFavoritesSettings>` components render both
 * sources (server + local) in the same UI, deduping by id, so both
 * stores share the exact same `TagFavorite` shape via
 * `lib/tag-favorites-schema.ts`.
 *
 * ## localStorage key priority chain
 *
 *   1. `curio.tag-favorites.local`     — current key (new writes go here)
 *   2. `curio.tag-presets.local`        — UC-05-04 era, kept readable
 *   3. `curio.views.local`              — original v1 era, kept readable
 *
 * The chain is consulted on read in priority order. Only the new key
 * is ever written. After the user's first write on the new code, the
 * legacy keys become cold and could be pruned, but the read chain
 * stays in place so re-imports from exported files / older browsers
 * keep working.
 *
 * Design rules (mirror the previous `lib/local-tag-presets.ts`):
 *   - SSR-safe: every entry point early-returns when `window` is
 *     undefined so importing this from a server component (or during
 *     SSR) is inert.
 *   - Corruption-tolerant: malformed / unparseable / schema-invalid
 *     localStorage yields `[]` rather than throwing — a bad local
 *     value must never white-screen the list page.
 *   - Whole-file semantics: every read/write touches the entire array;
 *     no per-favorite key.
 *   - Import accepts BOTH envelope keys (`presets` and `favorites`)
 *     AND the bare-array form, so an exported file from the previous
 *     version still imports cleanly.
 */

export const LOCAL_TAG_FAVORITES_KEY = 'curio.tag-favorites.local';

/**
 * Legacy keys (kept readable so users don't lose persisted favorites
 * across renames). New writes go to `LOCAL_TAG_FAVORITES_KEY`; the
 * legacy keys are only read by `readLocalTagFavorites` and
 * `importLocalTagFavorites`.
 */
export const LEGACY_TAG_PRESETS_KEY = 'curio.tag-presets.local';
export const LEGACY_VIEWS_KEY = 'curio.views.local';
/** Convenience: all read-keys in priority order. */
export const READ_KEYS: readonly string[] = [
  LOCAL_TAG_FAVORITES_KEY,
  LEGACY_TAG_PRESETS_KEY,
  LEGACY_VIEWS_KEY,
];

// ────────────────────────────────────────────────────────────────────────────
// Pure storage helpers
// ────────────────────────────────────────────────────────────────────────────

function hasWindow(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

/**
 * Read all local tag favorites. SSR / unavailable storage / corrupt
 * data all yield `[]`. Each entry is validated individually so one
 * bad favorite doesn't discard the rest.
 */
export function readLocalTagFavorites(): TagFavorite[] {
  if (!hasWindow()) return [];
  let raw: string | null = null;
  try {
    // Walk the priority chain. Stop at the first key with a value.
    for (const key of READ_KEYS) {
      const v = window.localStorage.getItem(key);
      if (v !== null) {
        raw = v;
        break;
      }
    }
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

  const arr = extractFavoritesArray(parsed);
  if (!arr) return [];

  const out: TagFavorite[] = [];
  for (const item of arr) {
    const result = TagFavoriteSchema.safeParse(item);
    if (result.success) out.push(result.data);
  }
  return out;
}

/**
 * Persist the full favorites array. No-op (returns false) when
 * storage is unavailable or throws (quota exceeded).
 */
export function writeLocalTagFavorites(favorites: TagFavorite[]): boolean {
  if (!hasWindow()) return false;
  try {
    // New writes go to the new key. Legacy keys are read-only from
    // here on out — see the module header.
    window.localStorage.setItem(LOCAL_TAG_FAVORITES_KEY, JSON.stringify(favorites));
    return true;
  } catch {
    return false;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Pure mutators (return the next array; do not persist)
// ────────────────────────────────────────────────────────────────────────────

export function addLocalTagFavorite(
  current: TagFavorite[],
  favorite: TagFavorite,
): TagFavorite[] {
  if (current.some((p) => p.id === favorite.id)) {
    throw new Error(`Tag favorite id collision: ${favorite.id}`);
  }
  if (current.some((p) => p.name === favorite.name)) {
    throw new Error(`Tag favorite name already exists: ${favorite.name}`);
  }
  return [...current, favorite];
}

export function deleteLocalTagFavorite(
  current: TagFavorite[],
  id: string,
): TagFavorite[] {
  return current.filter((p) => p.id !== id);
}

export function renameLocalTagFavorite(
  current: TagFavorite[],
  id: string,
  name: string,
): TagFavorite[] {
  const idx = current.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`Tag favorite not found: ${id}`);
  if (current.some((p) => p.id !== id && p.name === name)) {
    throw new Error(`Tag favorite name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...next[idx], name };
  return next;
}

export function setLocalTagFavoriteTags(
  current: TagFavorite[],
  id: string,
  tags: TagFavorite['tags'],
): TagFavorite[] {
  const idx = current.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`Tag favorite not found: ${id}`);
  const next = current.slice();
  next[idx] = { ...next[idx], tags };
  return next;
}

export function setLocalTagFavoriteOperators(
  current: TagFavorite[],
  id: string,
  operators: TagFavorite['operators'],
): TagFavorite[] {
  const idx = current.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`Tag favorite not found: ${id}`);
  const next = current.slice();
  next[idx] = { ...next[idx], operators };
  return next;
}

export function reorderLocalTagFavorites(
  current: TagFavorite[],
  orderedIds: string[],
): TagFavorite[] {
  const byId = new Map(current.map((p) => [p.id, p]));
  const out: TagFavorite[] = [];
  for (const id of orderedIds) {
    const p = byId.get(id);
    if (p) {
      out.push(p);
      byId.delete(id);
    }
  }
  for (const p of current) if (byId.has(p.id)) out.push(p);
  return out;
}

// ────────────────────────────────────────────────────────────────────────────
// Export / import — cross-device migration
// ────────────────────────────────────────────────────────────────────────────

/**
 * Serialize the current localStorage favorites to a JSON string. The
 * caller (settings page export button) wraps this in a Blob for the
 * browser file-save dialog. The output uses the `{ favorites: [...] }`
 * envelope so the shape matches the server file format.
 */
export function exportLocalTagFavorites(): string {
  return JSON.stringify({ favorites: readLocalTagFavorites() }, null, 2);
}

/**
 * Parse and merge favorites from a JSON string. Accepts the bare-array
 * form (`[...]`) and BOTH envelope keys (`{ favorites: [...] }` from
 * current code, `{ presets: [...] }` from the previous "tag-presets"
 * era). Schema-invalid entries and id/name collisions are skipped (the
 * caller surfaces a "已导入 N, 跳过 M" summary).
 */
export function importLocalTagFavorites(json: string): {
  added: number;
  skipped: number;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('导入失败:不是合法的 JSON');
  }
  const arr = extractFavoritesArray(parsed);
  if (!arr) throw new Error('导入失败:格式应为收藏数组或 { favorites: [...] }');

  const current = readLocalTagFavorites();
  const ids = new Set(current.map((p) => p.id));
  const names = new Set(current.map((p) => p.name));
  const next = current.slice();
  let added = 0;
  let skipped = 0;
  for (const item of arr) {
    const result = TagFavoriteSchema.safeParse(item);
    if (!result.success || ids.has(result.data.id) || names.has(result.data.name)) {
      skipped += 1;
      continue;
    }
    next.push(result.data);
    ids.add(result.data.id);
    names.add(result.data.name);
    added += 1;
  }
  writeLocalTagFavorites(next);
  return { added, skipped };
}

/**
 * Extract the favorites array from any of the three accepted shapes:
 *   - bare array `[...]`
 *   - `{ favorites: [...] }` (current envelope)
 *   - `{ presets: [...] }` (legacy envelope, from the previous code)
 *
 * Returns `null` if the input doesn't match any of those shapes.
 */
function extractFavoritesArray(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { favorites?: unknown; presets?: unknown };
    if (Array.isArray(obj.favorites)) return obj.favorites;
    if (Array.isArray(obj.presets)) return obj.presets;
  }
  return null;
}
