import { z } from 'zod';
import fs from 'node:fs/promises';
import { viewsAbsolutePath } from './path';
import { atomicWrite } from './frontmatter';
import { withFileLock } from './lock';

/**
 * UC-05-04 — saved views.
 *
 * A "view" is a named snapshot of (tag selection + view mode + sort order).
 * The user can save the current filter as a view, recall it later, and
 * share it via URL (`?saved=<id>`). Stored in `$USER_ROOT/views.json`,
 * gitignored — these are personal filter preferences, not data.
 *
 * Why a separate file (not in `user-config.json`):
 *   - views churn independently from config (each filter session may add /
 *     remove views; locale change shouldn't trigger a views write)
 *   - the schema is filter-specific and would crowd the config schema
 *   - keeps a failed views write from blocking config reads
 *
 * Mirrors `lib/user-config.ts`'s mtime-keyed cache + missing-file defaults
 * + atomic write + file lock. The lock is on the views.json path (not
 * per-view) because reads/writes always touch the whole file.
 */

// ────────────────────────────────────────────────────────────────────────────
// Schema
// ────────────────────────────────────────────────────────────────────────────

const DIMENSIONS = ['shape', 'modality', 'task', 'domain'] as const;
// UC-13-03 — the `only` mode was removed. We still ACCEPT it in persisted
// views for backward compatibility, migrating it to `include` on read.
const TAG_MODES = ['include', 'only', 'exclude'] as const;
const VIEW_MODES = ['card', 'list'] as const;
const SORT_FIELDS = [
  'fetchedAt',
  'createdAt',
  'stars',
  'forks',
  'size',
  'name',
  'language',
  'license',
] as const;
const SORT_ORDERS = ['asc', 'desc'] as const;

export const TagEntrySchema = z.object({
  dim: z.enum(DIMENSIONS),
  slug: z.string().min(1),
  // Migrate the legacy `only` mode to `include` (UC-13-03) so old persisted
  // views load without a 3-state ↔ 4-state mismatch.
  mode: z
    .enum(TAG_MODES)
    .transform((m): 'include' | 'exclude' => (m === 'only' ? 'include' : m)),
});

export const SavedViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  tags: z.array(TagEntrySchema),
  view: z.enum(VIEW_MODES),
  sort: z.object({
    by: z.enum(SORT_FIELDS),
    order: z.enum(SORT_ORDERS),
  }),
  createdAt: z.number().int(),
});

export const ViewsFileSchema = z.object({
  views: z.array(SavedViewSchema),
});

export type SavedView = z.infer<typeof SavedViewSchema>;
export type TagEntry = z.infer<typeof TagEntrySchema>;

// ────────────────────────────────────────────────────────────────────────────
// Loader (with mtime cache)
// ────────────────────────────────────────────────────────────────────────────

let cache: { mtimeMs: number | null; data: SavedView[] } | null = null;

/**
 * Load all saved views. Missing file → `[]`. Invalid JSON / schema → throw
 * so a typo'd file surfaces rather than silently wiping the user's saved
 * filters (better to make the mistake visible than to mask it).
 *
 * The caller (server action, page RSC) decides what to do with an empty
 * list — for the saved-views dropdown, `[]` means "no entries to show"
 * which is the desired empty state.
 */
export async function loadViews(): Promise<SavedView[]> {
  const abs = viewsAbsolutePath();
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

  const result = ViewsFileSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid views.json at ${abs}: ${result.error.issues
        .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
        .join('; ')}`,
    );
  }

  cache = { mtimeMs: stat.mtimeMs, data: result.data.views };
  return result.data.views;
}

/** Drop the in-process cache (tests + the dev hot-reload path). */
export function clearViewsCache(): void {
  cache = null;
}

// ────────────────────────────────────────────────────────────────────────────
// Mutators
// ────────────────────────────────────────────────────────────────────────────

/**
 * Atomically replace the views file with `next`. Goes through `withFileLock`
 * so two server actions racing (e.g. add + delete at once) can't lose data.
 * Writes JSON with a 2-space indent so the file stays diff-friendly when
 * the user puts views.json under git themselves (they don't have to, but
 * if they do, a `git diff views.json` should be readable).
 */
export async function saveViews(next: SavedView[]): Promise<void> {
  const abs = viewsAbsolutePath();
  const payload = JSON.stringify({ views: next }, null, 2);
  await withFileLock(abs, async () => {
    await atomicWrite(abs, payload);
    // The file's mtime is now newer than the cached value; force the next
    // read to hit disk. (atomicWrite updates mtime; the cache check below
    // would otherwise serve a stale `[]`.)
    cache = null;
  });
}

export async function addView(view: SavedView): Promise<SavedView[]> {
  const current = await loadViews();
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
  await saveViews(next);
  return next;
}

export async function deleteView(id: string): Promise<SavedView[]> {
  const current = await loadViews();
  const next = current.filter((v) => v.id !== id);
  if (next.length === current.length) {
    // No-op delete; don't touch disk to avoid bumping mtime needlessly.
    return current;
  }
  await saveViews(next);
  return next;
}

export async function renameView(id: string, name: string): Promise<SavedView[]> {
  const current = await loadViews();
  const idx = current.findIndex((v) => v.id === id);
  if (idx === -1) throw new Error(`View not found: ${id}`);
  if (current.some((v) => v.name === name)) {
    throw new Error(`View name already exists: ${name}`);
  }
  const next = current.slice();
  next[idx] = { ...current[idx], name };
  await saveViews(next);
  return next;
}

/**
 * Convenience: get a single view by id, or undefined if missing.
 * Used by the home page to hydrate `?saved=<id>` into a full filter state.
 */
export async function getView(id: string): Promise<SavedView | undefined> {
  const current = await loadViews();
  return current.find((v) => v.id === id);
}