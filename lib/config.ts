import fs from 'node:fs/promises';
import { z } from 'zod';
import { configAbsolutePath } from './path';

/**
 * Loader for `data/config.json` (the shipped user-tweakable config).
 *
 * Why a separate loader and not "just `fs.readFile` inline"?
 * - **Validation** — `data/config.json` is checked into git, so a typo here
 *   would crash the app. Zod gives a precise error pointing at the bad field.
 * - **Defaults** — the file is meant to be OPTIONAL: the project ships with
 *   `data/config.json`, but a fresh clone or a deleted file should still boot
 *   with sane defaults rather than 500-ing on the home page.
 * - **Caller chain** — `lib/path.ts:configAbsolutePath()` is the one source
 *   of truth for the file location; `loadConfig` is its only caller today.
 *
 * Cache strategy mirrors `lib/taxonomy.ts:loadTaxonomy`:
 * - Process-local, mtime-keyed cache → re-read only when the file changes.
 * - Tests call `clearConfigCache()` in `beforeEach` to avoid leakage.
 */

/* ────────────────────────────────────────────────────────────────────────── */
/*  Schema                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

export const Theme = z.enum(['light', 'dark', 'system']);
export type Theme = z.infer<typeof Theme>;

/**
 * The columnsVisible list is a closed set — anything else is likely a typo.
 * We intentionally keep this list short and explicit; M2-T4 is the first time
 * these fields are actually consumed, so widening the set later is cheap.
 */
export const KNOWN_COLUMNS = [
  'stars',
  'shape',
  'modality',
  'task',
  'domain-app',
  'status',
  'priority',
  'fetchedAt',
] as const;
export type KnownColumn = (typeof KNOWN_COLUMNS)[number];

const ConfigSchema = z.object({
  schemaVersion: z.literal(1),
  theme: Theme,
  defaultSort: z.object({
    by: z.string().min(1),
    order: z.enum(['asc', 'desc']),
  }),
  columnsVisible: z.array(z.enum(KNOWN_COLUMNS)),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

/**
 * Hard-coded defaults used when `data/config.json` is missing entirely.
 * Must match the shape of `data/config.json` shipped in git so the visible
 * behavior is identical whether the file is absent or present with these
 * values.
 */
export const DEFAULT_CONFIG: AppConfig = {
  schemaVersion: 1,
  theme: 'system',
  defaultSort: { by: 'fetchedAt', order: 'desc' },
  columnsVisible: ['stars', 'shape', 'modality', 'task', 'domain-app', 'status', 'priority', 'fetchedAt'],
};

/* ────────────────────────────────────────────────────────────────────────── */
/*  Load                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

let cache: { mtimeMs: number; data: AppConfig } | null = null;

/**
 * Load and validate `data/config.json`.
 *
 * Behavior:
 * - **Missing file** → returns `DEFAULT_CONFIG` (no throw). The file is
 *   optional; the app boots fine without it.
 * - **Corrupt JSON** → throws `Error` with a message that includes the path
 *   and the JSON.parse error (so the user can fix their file).
 * - **Schema mismatch** (e.g. typo in `theme`, unknown column, missing
 *   `schemaVersion`) → throws with a Zod-issues-formatted message.
 *
 * The result is cached by the file's `mtimeMs` so a server-rendered page
 * doesn't re-parse on every render. Call `clearConfigCache()` after writing
 * to the file in tests / hot-reload paths.
 *
 * @example
 *   const cfg = await loadConfig();
 *   const cls = cfg.theme === 'dark' ? 'dark' : '';
 *   // <html className={cls}>
 */
export async function loadConfig(): Promise<AppConfig> {
  const abs = configAbsolutePath();
  let stat;
  try {
    stat = await fs.stat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return DEFAULT_CONFIG;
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

  const result = ConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid config.json at ${abs}: ${result.error.issues
        .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
        .join('; ')}`,
    );
  }

  cache = { mtimeMs: stat.mtimeMs, data: result.data };
  return result.data;
}

/** Drop the in-process cache (tests + the dev hot-reload path). */
export function clearConfigCache(): void {
  cache = null;
}
