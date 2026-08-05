import fs from 'node:fs/promises';
import { collectionsAbsolutePath } from './path';
import { atomicWrite } from './frontmatter';
import { withFileLock } from './lock';
import {
  RepoPresetsFileSchema as CollectionsFileSchema,
  type RepoPreset as Collection,
} from './local-repo-presets';

/**
 * UC-17-01 — server-stored admin repo collections (admin, shared).
 *
 * The admin twin of `lib/local-repo-presets.ts` (IF-20-01). Stored in
 * `$USER_ROOT/collections.json`, gitignored. Mirrors the file-lock +
 * atomic-write + mtime-cache patterns of `lib/tag-favorites-store.ts` so a
 * `collections.json` write can't race with a read on the list page.
 *
 * Why a separate file (not in `user-config.json`): collections churn
 * independently from locale / uiVisibility settings; keeping them apart
 * prevents a CRUD write from racing a config change.
 *
 * The Zod schema (`CollectionsFileSchema` / `CollectionSchema`) lives in
 * `lib/local-repo-presets.ts` so it stays browser-safe (no `node:fs`); the
 * server side imports the schema back for validation. One source of truth
 * guarantees the server-stored and client-stored shapes round-trip.
 */

import {
  RepoPresetSchema,
  RepoPresetsFileSchema,
  type RepoPreset,
} from './local-repo-presets';

export { RepoPresetSchema, RepoPresetsFileSchema, type RepoPreset };

// ────────────────────────────────────────────────────────────────────────────
// Loader (with mtime cache)
// ────────────────────────────────────────────────────────────────────────────

let cache: { mtimeMs: number | null; data: Collection[] } | null = null;

/**
 * Load all admin collections. Missing file → `[]`. Invalid JSON / schema
 * → throw so a typo'd file surfaces rather than silently wiping (matches
 * `loadTagPresets` discipline).
 */
export async function loadCollections(): Promise<Collection[]> {
  const abs = collectionsAbsolutePath();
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

  const result = CollectionsFileSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid collections.json at ${abs}: ${result.error.issues
        .map((iss: { path: Array<string | number>; message: string }) =>
          `${iss.path.join('.') || '<root>'}: ${iss.message}`,
        )
        .join('; ')}`,
    );
  }

  cache = { mtimeMs: stat.mtimeMs, data: result.data.collections };
  return result.data.collections;
}

/** Drop the in-process cache (tests + the dev hot-reload path). */
export function clearCollectionsCache(): void {
  cache = null;
}

export async function getCollection(id: string): Promise<Collection | undefined> {
  const current = await loadCollections();
  return current.find((c) => c.id === id);
}
