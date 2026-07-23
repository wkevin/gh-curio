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

export const LOCAL_REPO_PRESETS_KEY = 'curio.repo-presets.local';
/**
 * Legacy key from before the UC-17-01 rename ("仓库集合" → "仓库集").
 * Kept readable so users don't lose persisted sets across the rename. New
 * writes go to the new key; the old key is only read by `readLocalRepoPresets`.
 */
export const LEGACY_LOCAL_REPO_PRESETS_KEY = 'curio.collections.local';
/**
 * Legacy key from before the UC-17-01 rename (read only on this side;
 * new writes go to LOCAL_REPO_PRESETS_KEY).
 */

/** Repo collection schema — explicit slug list (not derived from filters). */
export const RepoPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  repoSlugs: z.array(z.string().min(1)),
  createdAt: z.number().int(),
});

export const RepoPresetsFileSchema = z.object({
  collections: z.array(RepoPresetSchema),
});

export type RepoPreset = z.infer<typeof RepoPresetSchema>;

/**
 * Backward-compat alias — old name from the pre-UC-17-01-rename
 * collection type. Aliased to the new type so older imports (third-party
 * callers) keep working across the rename.
 */
export type Collection = RepoPreset;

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
export function readLocalRepoPresets(): RepoPreset[] {
  if (!hasWindow()) return [];
  let raw: string | null;
  try {
    // UC-17-01 — try the new key first; fall back to the legacy key
    // from before the rename so users don't lose persisted sets.
    raw = window.localStorage.getItem(LOCAL_REPO_PRESETS_KEY);
    if (raw === null) raw = window.localStorage.getItem(LEGACY_LOCAL_REPO_PRESETS_KEY);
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

  const out: RepoPreset[] = [];
  for (const item of arr) {
    const result = RepoPresetSchema.safeParse(item);
    if (result.success) out.push(result.data);
  }
  return out;
}

/**
 * Persist the full collections array. No-op (returns false) when storage is
 * unavailable or throws (quota exceeded).
 */
export function writeLocalRepoPresets(collections: RepoPreset[]): boolean {
  if (!hasWindow()) return false;
  try {
    // UC-17-01 — new writes go to the new key. The legacy
    // `curio.collections.local` key is only read (see `readLocalRepoPresets`)
    // so users don't lose persisted sets across the rename.
    window.localStorage.setItem(LOCAL_REPO_PRESETS_KEY, JSON.stringify(collections));
    return true;
  } catch {
    return false;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Pure mutators (return the next array; do not persist)
// ────────────────────────────────────────────────────────────────────────────

export function addLocalRepoPreset(
  current: RepoPreset[],
  collection: RepoPreset,
): RepoPreset[] {
  if (current.some((c) => c.id === collection.id)) {
    throw new Error(`Collection id collision: ${collection.id}`);
  }
  if (current.some((c) => c.name === collection.name)) {
    throw new Error(`Collection name already exists: ${collection.name}`);
  }
  return [...current, collection];
}

export function deleteLocalRepoPreset(
  current: RepoPreset[],
  id: string,
): RepoPreset[] {
  return current.filter((c) => c.id !== id);
}

export function renameLocalRepoPreset(
  current: RepoPreset[],
  id: string,
  name: string,
): RepoPreset[] {
  const idx = current.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error(`Collection not found: ${id}`);
  if (current.some((c) => c.id !== id && c.name === name)) {
    throw new Error(`Collection name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...next[idx], name };
  return next;
}

export function setLocalRepoPresetRepos(
  current: RepoPreset[],
  id: string,
  repoSlugs: string[],
): RepoPreset[] {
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
export function reorderLocalRepoPresets(
  current: RepoPreset[],
  orderedIds: string[],
): RepoPreset[] {
  const byId = new Map(current.map((c) => [c.id, c]));
  const out: RepoPreset[] = [];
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

export function exportLocalRepoPresets(): string {
  return JSON.stringify({ collections: readLocalRepoPresets() }, null, 2);
}

export function importLocalRepoPresets(json: string): {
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

  const current = readLocalRepoPresets();
  const ids = new Set(current.map((c) => c.id));
  const names = new Set(current.map((c) => c.name));
  const next = current.slice();
  let added = 0;
  let skipped = 0;
  for (const item of arr) {
    const result = RepoPresetSchema.safeParse(item);
    if (!result.success || ids.has(result.data.id) || names.has(result.data.name)) {
      skipped += 1;
      continue;
    }
    next.push(result.data);
    ids.add(result.data.id);
    names.add(result.data.name);
    added += 1;
  }
  writeLocalRepoPresets(next);
  return { added, skipped };
}
