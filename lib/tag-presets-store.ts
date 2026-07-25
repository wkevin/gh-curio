import fs from 'node:fs/promises';
import { tagPresetsAbsolutePath } from './path';
import { atomicWrite } from './frontmatter';
import { withFileLock } from './lock';
import { RepoPresetsFileSchema, type RepoPreset } from './tag-presets-schema';

/**
 * UC-05-04 / IF-04-05 — server-stored tag presets (admin, shared).
 *
 * A "view" is a named snapshot of (tag selection + view mode + sort order).
 * The user can save the current filter as a view, recall it later, and
 * share it via URL (`?saved=<id>`). Stored in `$USER_ROOT/tag-presets.json`,
 * gitignored — these are personal filter preferences, not data.
 *
 * The Zod schema now lives in `lib/tag-presets-schema.ts` (pure, zod-only) so the
 * client-side twin `lib/local-tag-presets.ts` (IF-04-13) can share the exact same
 * shape without pulling this module's `node:fs` imports into the browser
 * bundle. The schema + types are re-exported here so existing
 * `from '@/lib/tag-presets-store'` consumers keep working.
 *
 * Why a separate file (not in `user-config.json`):
 *   - views churn independently from config (each filter session may add /
 *     remove views; locale change shouldn't trigger a views write)
 *   - the schema is filter-specific and would crowd the config schema
 *   - keeps a failed views write from blocking config reads
 *
 * Mirrors `lib/user-config.ts`'s mtime-keyed cache + missing-file defaults
 * + atomic write + file lock. The lock is on the tag-presets.json path (not
 * per-view) because reads/writes always touch the whole file.
 */

export {
  TagEntrySchema,
  RepoPresetSchema,
  RepoPresetsFileSchema,
  type RepoPreset,
  type TagEntry,
} from './tag-presets-schema';

// ────────────────────────────────────────────────────────────────────────────
// Loader (with mtime cache)
// ────────────────────────────────────────────────────────────────────────────

let cache: { mtimeMs: number | null; data: RepoPreset[] } | null = null;

/**
 * Load all tag presets. Missing file → `[]`. Invalid JSON / schema → throw
 * so a typo'd file surfaces rather than silently wiping the user's saved
 * filters (better to make the mistake visible than to mask it).
 *
 * The caller (server action, page RSC) decides what to do with an empty
 * list — for the tag-presets dropdown, `[]` means "no entries to show"
 * which is the desired empty state.
 */
export async function loadTagPresets(): Promise<RepoPreset[]> {
  const abs = tagPresetsAbsolutePath();
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  if (cache && cache.mtimeMs === stat.mtimeMs) {
    return cache.data;
  }

  const raw = await fs.readFile(abs, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Failed to parse ${abs}: ${(err as Error).message}. Fix the JSON or delete the file to fall back to defaults.`,
    );
  }

  const result = RepoPresetsFileSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid tag-presets.json at ${abs}: ${result.error.issues
        .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
        .join('; ')}`,
    );
  }

  cache = { mtimeMs: stat.mtimeMs, data: result.data.presets };
  return result.data.presets;
}

/** Drop the in-process cache (tests + the dev hot-reload path). */
export function clearTagPresetsCache(): void {
  cache = null;
}

// ────────────────────────────────────────────────────────────────────────────
// Mutators
// ────────────────────────────────────────────────────────────────────────────

/**
 * Atomically replace the views file with `next`. Goes through `withFileLock`
 * so two server actions racing (e.g. add + delete at once) can't lose data.
 * Writes JSON with a 2-space indent so the file stays diff-friendly when
 * the user puts tag-presets.json under git themselves (they don't have to, but
 * if they do, a `git diff tag-presets.json` should be readable).
 */
export async function saveTagPresets(next: RepoPreset[]): Promise<void> {
  const abs = tagPresetsAbsolutePath();
  const payload = JSON.stringify({ presets: next }, null, 2);
  await withFileLock(abs, async () => {
    await atomicWrite(abs, payload);
    // The file's mtime is now newer than the cached value; force the next
    // read to hit disk. (atomicWrite updates mtime; the cache check below
    // would otherwise serve a stale `[]`.)
    cache = null;
  });
}

export async function addTagPreset(view: RepoPreset): Promise<RepoPreset[]> {
  const current = await loadTagPresets();
  // Reject duplicates by id — server actions shouldn't generate duplicates
  // but defending here makes the store safe to call from any path.
  if (current.some((v) => v.id === view.id)) {
    throw new Error(`View id collision: ${view.id}`);
  }
  // Reject duplicate names — the dropdown is the only consumer and a
  // duplicate name would be confusing. The caller is responsible for
  // checking uniqueness before submit; this is a safety net.
  if (current.some((v) => v.name === view.name)) {
    throw new Error(`View name already exists: ${view.name}`);
  }
  const next = [...current, view];
  await saveTagPresets(next);
  return next;
}

export async function deleteTagPreset(id: string): Promise<RepoPreset[]> {
  const current = await loadTagPresets();
  const next = current.filter((v) => v.id !== id);
  if (next.length === current.length) {
    // No-op delete; don't touch disk to avoid bumping mtime needlessly.
    return current;
  }
  await saveTagPresets(next);
  return next;
}

export async function renameTagPreset(id: string, name: string): Promise<RepoPreset[]> {
  const current = await loadTagPresets();
  const idx = current.findIndex((v) => v.id === id);
  if (idx === -1) throw new Error(`View not found: ${id}`);
  if (current.some((v) => v.name === name)) {
    throw new Error(`View name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...current[idx], name };
  await saveTagPresets(next);
  return next;
}

/**
 * UC-05-04 优化升级 — replace the `tags[]` of an existing view. Preserves
 * the view's `name` / `view` / `sort` fields; only the tag list is
 * replaced. Caller is responsible for validating the new tags against
 * `taxonomy` (and the dependency-rule hidden dims) before invoking —
 * this function does not enforce them so the round-trip remains a
 * simple list-replace.
 */
export async function updateTagPresetTags(
  id: string,
  tags: RepoPreset['tags'],
): Promise<RepoPreset[]> {
  return updateTagPresetTagsAndOperators(id, tags, undefined);
}

/**
 * IF-23-01 / UC-20-01 — atomic update of BOTH `tags[]` and `operators`.
 * Pass `operators = undefined` to leave the operator map untouched.
 * Used by the TagsPanel edit form when the user flips an OR/AND switch
 * alongside add/remove tag operations.
 */
export async function updateTagPresetTagsAndOperators(
  id: string,
  tags: RepoPreset['tags'],
  operators: RepoPreset['operators'],
): Promise<RepoPreset[]> {
  const current = await loadTagPresets();
  const idx = current.findIndex((v) => v.id === id);
  if (idx === -1) throw new Error(`View not found: ${id}`);
  const next = current.slice();
  next[idx] = {
    ...current[idx],
    tags,
    ...(operators != null ? { operators } : {}),
  };
  await saveTagPresets(next);
  return next;
}

/**
 * Convenience: get a single view by id, or undefined if missing.
 * Used by the home page to hydrate `?saved=<id>` into a full filter state.
 */
export async function getTagPreset(id: string): Promise<RepoPreset | undefined> {
  const current = await loadTagPresets();
  return current.find((v) => v.id === id);
}

/**
 * Reorder the stored views to match `orderedIds` (UC-05-04 优化升级). Ids not
 * present are ignored; views missing from `orderedIds` keep their relative
 * order and are appended (safe for a partial order of just the admin-source
 * ids). No-op write avoided when the order is already identical.
 */
export async function reorderTagPresets(orderedIds: string[]): Promise<RepoPreset[]> {
  const current = await loadTagPresets();
  const byId = new Map(current.map((v) => [v.id, v]));
  const out: RepoPreset[] = [];
  for (const id of orderedIds) {
    const v = byId.get(id);
    if (v) {
      out.push(v);
      byId.delete(id);
    }
  }
  for (const v of current) if (byId.has(v.id)) out.push(v);
  if (out.every((v, i) => v.id === current[i]?.id)) return current; // already in order
  await saveTagPresets(out);
  return out;
}