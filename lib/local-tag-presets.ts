import { RepoPresetSchema, type RepoPreset } from './tag-presets-schema';
export { RepoPresetSchema, type RepoPreset };

/**
 * IF-04-13 — browser-local tag presets (user-owned, client-side only).
 *
 * The client twin of `lib/tag-presets-store.ts` (IF-04-05, server-stored
 * admin presets). These live in `localStorage` under a single key and
 * never touch the server — they're personal to the browser. UC-05-04
 * renders both sources in the same `<TagsPanel>`, deduping by id, so
 * both stores share the exact same `RepoPreset` shape via
 * `lib/tag-presets-schema.ts`.
 *
 * Design rules:
 *   - SSR-safe: every entry point early-returns when `window` is undefined
 *     so importing this from a server component (or during SSR) is inert.
 *   - Corruption-tolerant: malformed / unparseable / schema-invalid
 *     localStorage value degrades to `[]` rather than throwing — a bad
 *     local value must never white-screen the list page.
 *   - Whole-file semantics: every read/write touches the entire array;
 *     no per-preset key.
 */

export const LOCAL_TAG_PRESETS_KEY = 'curio.tag-presets.local';

/**
 * Legacy key from before the UC-05-04 rename ("标签集合" → "标签预设",
 * "saved view" → "tag preset"). Kept readable so users don't lose
 * persisted sets across the rename. New writes go to the new key;
 * the old key is only read by `readLocalTagPresets`.
 */
export const LEGACY_LOCAL_TAG_PRESETS_KEY = 'curio.views.local';

// ────────────────────────────────────────────────────────────────────────────
// Pure storage helpers
// ────────────────────────────────────────────────────────────────────────────

function hasWindow(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

/**
 * Read all local tag presets. SSR / unavailable storage / corrupt data
 * all yield `[]`. Each entry is validated individually so one bad
 * preset doesn't discard the rest.
 */
export function readLocalTagPresets(): RepoPreset[] {
  if (!hasWindow()) return [];
  let raw: string | null;
  try {
    // Try the new key first; fall back to the legacy key so users don't
    // lose persisted sets across the rename.
    raw = window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY);
    if (raw === null) raw = window.localStorage.getItem(LEGACY_LOCAL_TAG_PRESETS_KEY);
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

  // Accept either the bare array or a `{ presets: [...] }` envelope so
  // an exported file also loads.
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { presets?: unknown }).presets)
      ? (parsed as { presets?: unknown[] }).presets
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
 * Persist the full presets array. No-op (returns false) when storage is
 * unavailable or throws (quota exceeded).
 */
export function writeLocalTagPresets(presets: RepoPreset[]): boolean {
  if (!hasWindow()) return false;
  try {
    // New writes go to the new key. The legacy key is only read (see
    // `readLocalTagPresets`) so users don't lose persisted sets
    // across the rename.
    window.localStorage.setItem(LOCAL_TAG_PRESETS_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Pure mutators (return the next array; do not persist)
// ────────────────────────────────────────────────────────────────────────────

export function addLocalTagPreset(
  current: RepoPreset[],
  preset: RepoPreset,
): RepoPreset[] {
  if (current.some((p) => p.id === preset.id)) {
    throw new Error(`Tag preset id collision: ${preset.id}`);
  }
  if (current.some((p) => p.name === preset.name)) {
    throw new Error(`Tag preset name already exists: ${preset.name}`);
  }
  return [...current, preset];
}

export function deleteLocalTagPreset(
  current: RepoPreset[],
  id: string,
): RepoPreset[] {
  return current.filter((p) => p.id !== id);
}

export function renameLocalTagPreset(
  current: RepoPreset[],
  id: string,
  name: string,
): RepoPreset[] {
  const idx = current.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`Tag preset not found: ${id}`);
  if (current.some((p) => p.id !== id && p.name === name)) {
    throw new Error(`Tag preset name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...next[idx], name };
  return next;
}

export function setLocalTagPresetTags(
  current: RepoPreset[],
  id: string,
  tags: RepoPreset['tags'],
): RepoPreset[] {
  const idx = current.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`Tag preset not found: ${id}`);
  const next = current.slice();
  next[idx] = { ...next[idx], tags };
  return next;
}

/**
 * IF-23-01 / UC-20-01 — replace a preset's per-dim include operator map.
 * Mirrors `setLocalTagPresetTags` so the `useLocalTagPresets` hook can offer
 * a parallel `.setPresetOps(id, ops)` API.
 */
export function setLocalTagPresetOperators(
  current: RepoPreset[],
  id: string,
  operators: RepoPreset['operators'],
): RepoPreset[] {
  const idx = current.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`Tag preset not found: ${id}`);
  const next = current.slice();
  next[idx] = { ...next[idx], operators };
  return next;
}

/**
 * Reorder `current` to match `orderedIds`. Ids not in `current` are
 * ignored; missing ids keep relative order and are appended.
 */
export function reorderLocalTagPresets(
  current: RepoPreset[],
  orderedIds: string[],
): RepoPreset[] {
  const byId = new Map(current.map((p) => [p.id, p]));
  const out: RepoPreset[] = [];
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

export function exportLocalTagPresets(): string {
  return JSON.stringify({ presets: readLocalTagPresets() }, null, 2);
}

export function importLocalTagPresets(json: string): {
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
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { presets?: unknown[] }).presets)
      ? (parsed as { presets?: unknown[] }).presets
      : null;
  if (!arr) throw new Error('导入失败:格式应为预设数组或 { presets: [...] }');

  const current = readLocalTagPresets();
  const ids = new Set(current.map((p) => p.id));
  const names = new Set(current.map((p) => p.name));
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
  writeLocalTagPresets(next);
  return { added, skipped };
}
