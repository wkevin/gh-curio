import fs from 'node:fs/promises';
import { z } from 'zod';
import {
  tagFavoritesAbsolutePath,
  tagPresetsAbsolutePath,
} from './path';
import { atomicWrite } from './frontmatter';
import { withFileLock } from './lock';
import {
  TagFavoritesFileSchema,
  type TagFavorite,
} from './tag-favorites-schema';

// The old schema is intentionally distinct (envelope key `presets` not
// `favorites`) so a fresh write to the new file doesn't risk accidentally
// matching the legacy shape. Inlined here as a one-shot migration helper
// because `lib/tag-presets-schema.ts` was deleted in the rename.
//
// Item shape matches the current `TagEntrySchema` minus the rename —
// the legacy `only` mode is migrated to `include` on read, same as the
// current schema.
const LegacyTagEntrySchema = z.object({
  dim: z.enum(['shape', 'modality', 'task', 'domain', 'industry']),
  slug: z.string().min(1),
  mode: z
    .enum(['include', 'only', 'exclude'])
    .transform((m): 'include' | 'exclude' => (m === 'only' ? 'include' : m)),
});

const LegacyTagPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  tags: z.array(LegacyTagEntrySchema),
  view: z.enum(['card', 'list']),
  sort: z.object({
    by: z.enum([
      'fetchedAt',
      'createdAt',
      'stars',
      'forks',
      'size',
      'name',
      'language',
      'license',
    ]),
    order: z.enum(['asc', 'desc']),
  }),
  createdAt: z.number().int(),
  operators: z
    .record(z.enum(['shape', 'modality', 'task', 'domain', 'industry']), z.enum(['OR', 'AND']))
    .optional(),
});

const LegacyTagPresetsFileSchema = z.object({
  presets: z.array(LegacyTagPresetSchema),
});

/**
 * Server-stored tag favorites (admin, shared).
 *
 * A "tag favorite" is a named snapshot of (tag selection + view mode
 * + sort order + per-dim operator). The user can save the current
 * filter as a favorite, recall it later, and activate it via URL
 * (`?fav=<id>`). Stored in `$USER_ROOT/tag-favorites.json`, gitignored.
 *
 * The Zod schema now lives in `lib/tag-favorites-schema.ts` (pure,
 * zod-only) so the client-side twin `lib/local-tag-favorites.ts` can
 * share the exact same shape without pulling this module's `node:fs`
 * imports into the browser bundle.
 *
 * ## Migration from `tag-presets.json`
 *
 * The first read on a fresh deploy may find a legacy
 * `tag-presets.json` (the previous file name) and an empty / missing
 * `tag-favorites.json`. `loadTagFavorites()` performs a one-time,
 * idempotent migration:
 *
 *   1. Detect old file (exists) + new file (missing) → load old data
 *      via the legacy `RepoPresetsFileSchema`
 *   2. Atomically write the new file (`{ favorites: [...] }` envelope)
 *      with the migrated content
 *   3. Delete the old file
 *   4. Return the loaded list (and update the mtime cache)
 *
 * Subsequent reads only look at the new path. The old
 * `tagPresetsAbsolutePath` helper stays exported so this module can
 * resolve the migration source — it's a private contract.
 */

export {
  TagEntrySchema,
  TagFavoriteSchema,
  TagFavoritesFileSchema,
  type TagFavorite,
  type TagEntry,
  type FavoriteOperator,
} from './tag-favorites-schema';

// ────────────────────────────────────────────────────────────────────────────
// Loader (with mtime cache + one-time migration)
// ────────────────────────────────────────────────────────────────────────────

let cache: { mtimeMs: number | null; data: TagFavorite[] } | null = null;

/**
 * Load all tag favorites. Missing file → `[]`. Invalid JSON / schema → throw
 * so a typo'd file surfaces rather than silently wiping the user's saved
 * filters (better to make the mistake visible than to mask it).
 *
 * One-time migration from `tag-presets.json` happens here; see module
 * header for the contract.
 */
export async function loadTagFavorites(): Promise<TagFavorite[]> {
  // ── Step 1: one-time migration. Only runs when the new file is
  //    absent and the legacy file is present. We do the rename BEFORE
  //    the mtime-cache check so the next read sees the new path's mtime.
  const newAbs = tagFavoritesAbsolutePath();
  const oldAbs = tagPresetsAbsolutePath();
  const [newStat, oldStat] = await Promise.all([
    safeStat(newAbs),
    safeStat(oldAbs),
  ]);
  if (!newStat && oldStat) {
    await migrateLegacyFavoritesFile(oldAbs, newAbs);
  }

  // ── Step 2: normal load path (new file).
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(newAbs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  if (cache && cache.mtimeMs === stat.mtimeMs) {
    return cache.data;
  }

  const raw = await fs.readFile(newAbs, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Failed to parse ${newAbs}: ${(err as Error).message}. Fix the JSON or delete the file to fall back to defaults.`,
    );
  }

  const result = TagFavoritesFileSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid tag-favorites.json at ${newAbs}: ${result.error.issues
        .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
        .join('; ')}`,
    );
  }

  cache = { mtimeMs: stat.mtimeMs, data: result.data.favorites };
  return result.data.favorites;
}

/** Drop the in-process cache (tests + the dev hot-reload path). */
export function clearTagFavoritesCache(): void {
  cache = null;
}

async function safeStat(abs: string): Promise<Awaited<ReturnType<typeof fs.stat>> | null> {
  try {
    return await fs.stat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Move the legacy `tag-presets.json` content into the new
 * `tag-favorites.json` shape and delete the old file. Wrapped in a
 * file lock (on the NEW path) so two concurrent reads don't race the
 * rename. On any read/write error mid-migration, the old file is left
 * untouched so a future load can retry.
 */
async function migrateLegacyFavoritesFile(oldAbs: string, newAbs: string): Promise<void> {
  const raw = await fs.readFile(oldAbs, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    // Old file is corrupt — don't migrate, but don't block new writes
    // either. Surface the parse error so the user can investigate.
    throw new Error(
      `Failed to parse legacy ${oldAbs} during migration: ${(err as Error).message}. ` +
        'Fix the file manually or delete it to proceed.',
    );
  }
  // Validate against the OLD schema (envelope key `presets`). Reject
  // anything that wouldn't have been a valid tag-presets file to begin
  // with so we don't carry schema-invalid data into the new file.
  const legacy = LegacyTagPresetsFileSchema.safeParse(parsed);
  if (!legacy.success) {
    throw new Error(
      `Invalid legacy ${oldAbs} during migration: ${legacy.error.issues
        .map((i: { path: (string | number)[]; message: string }) =>
          `${i.path.join('.') || '<root>'}: ${i.message}`,
        )
        .join('; ')}`,
    );
  }
  // Translate the legacy list into the new shape (same item shape, just
  // a different envelope key). Cast through `unknown` so the new
  // envelope type check doesn't reject the `presets` field that no
  // longer exists in the new schema.
  const migrated: TagFavorite[] = legacy.data.presets as unknown as TagFavorite[];
  const payload = JSON.stringify({ favorites: migrated }, null, 2);
  await withFileLock(newAbs, async () => {
    await atomicWrite(newAbs, payload);
    // Best-effort delete the legacy file. A failure here doesn't block
    // the migration — the new file already has the data and future
    // loads will only check the new path. Log via stderr; tests can
    // ignore.
    try {
      await fs.unlink(oldAbs);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(
        `[tag-favorites] migrated to ${newAbs} but failed to delete legacy ${oldAbs}: ${(err as Error).message}`,
      );
    }
    cache = null;
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Mutators
// ────────────────────────────────────────────────────────────────────────────

/**
 * Atomically replace the favorites file with `next`. Goes through
 * `withFileLock` so two server actions racing (e.g. add + delete at
 * once) can't lose data. Writes JSON with a 2-space indent so the
 * file stays diff-friendly when the user puts tag-favorites.json
 * under git themselves.
 */
export async function saveTagFavorites(next: TagFavorite[]): Promise<void> {
  const abs = tagFavoritesAbsolutePath();
  const payload = JSON.stringify({ favorites: next }, null, 2);
  await withFileLock(abs, async () => {
    await atomicWrite(abs, payload);
    // The file's mtime is now newer than the cached value; force the
    // next read to hit disk.
    cache = null;
  });
}

export async function addTagFavorite(favorite: TagFavorite): Promise<TagFavorite[]> {
  const current = await loadTagFavorites();
  // Reject duplicates by id — server actions shouldn't generate
  // duplicates but defending here makes the store safe to call from
  // any path.
  if (current.some((v) => v.id === favorite.id)) {
    throw new Error(`Tag favorite id collision: ${favorite.id}`);
  }
  // Reject duplicate names — the chip strip is the only consumer and
  // a duplicate name would be confusing. The caller is responsible
  // for checking uniqueness before submit; this is a safety net.
  if (current.some((v) => v.name === favorite.name)) {
    throw new Error(`Tag favorite name already exists: ${favorite.name}`);
  }
  const next = [...current, favorite];
  await saveTagFavorites(next);
  return next;
}

export async function deleteTagFavorite(id: string): Promise<TagFavorite[]> {
  const current = await loadTagFavorites();
  const next = current.filter((v) => v.id !== id);
  if (next.length === current.length) {
    // No-op delete; don't touch disk to avoid bumping mtime needlessly.
    return current;
  }
  await saveTagFavorites(next);
  return next;
}

export async function renameTagFavorite(id: string, name: string): Promise<TagFavorite[]> {
  const current = await loadTagFavorites();
  const idx = current.findIndex((v) => v.id === id);
  if (idx === -1) throw new Error(`Tag favorite not found: ${id}`);
  if (current.some((v) => v.name === name)) {
    throw new Error(`Tag favorite name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...current[idx], name };
  await saveTagFavorites(next);
  return next;
}

/**
 * Replace the `tags[]` of an existing favorite. Preserves the
 * favorite's `name` / `view` / `sort` fields; only the tag list is
 * replaced. Caller is responsible for validating the new tags against
 * `taxonomy` (and the dependency-rule hidden dims) before invoking —
 * this function does not enforce them so the round-trip remains a
 * simple list-replace.
 */
export async function updateTagFavoriteTags(
  id: string,
  tags: TagFavorite['tags'],
): Promise<TagFavorite[]> {
  return updateTagFavoriteTagsAndOperators(id, tags, undefined);
}

/**
 * Atomic update of BOTH `tags[]` and `operators`. Pass `operators =
 * undefined` to leave the operator map untouched. Used by the
 * TagFavoritesBar edit form when the user flips an OR/AND switch
 * alongside add/remove tag operations.
 */
export async function updateTagFavoriteTagsAndOperators(
  id: string,
  tags: TagFavorite['tags'],
  operators: TagFavorite['operators'],
): Promise<TagFavorite[]> {
  const current = await loadTagFavorites();
  const idx = current.findIndex((v) => v.id === id);
  if (idx === -1) throw new Error(`Tag favorite not found: ${id}`);
  const next = current.slice();
  next[idx] = {
    ...current[idx],
    tags,
    ...(operators != null ? { operators } : {}),
  };
  await saveTagFavorites(next);
  return next;
}

/**
 * Convenience: get a single favorite by id, or undefined if missing.
 * Used by the home page to hydrate `?fav=<id>` into a full filter
 * state.
 */
export async function getTagFavorite(id: string): Promise<TagFavorite | undefined> {
  const current = await loadTagFavorites();
  return current.find((v) => v.id === id);
}

/**
 * Reorder the stored favorites to match `orderedIds`. Ids not present
 * are ignored; favorites missing from `orderedIds` keep their relative
 * order and are appended (safe for a partial order of just the
 * admin-source ids). No-op write avoided when the order is already
 * identical.
 */
export async function reorderTagFavorites(orderedIds: string[]): Promise<TagFavorite[]> {
  const current = await loadTagFavorites();
  const byId = new Map(current.map((v) => [v.id, v]));
  const out: TagFavorite[] = [];
  for (const id of orderedIds) {
    const v = byId.get(id);
    if (v) {
      out.push(v);
      byId.delete(id);
    }
  }
  for (const v of current) if (byId.has(v.id)) out.push(v);
  if (out.every((v, i) => v.id === current[i]?.id)) return current; // already in order
  await saveTagFavorites(out);
  return out;
}
