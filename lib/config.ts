import fs from 'node:fs/promises';
import { z } from 'zod';
import { configAbsolutePath, userConfigAbsolutePath } from './path';
import { mergeEffectiveConfig } from './load-effective-config';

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
  'domain',
  'industry',
  'status',
  'priority',
  'fetchedAt',
] as const;
export type KnownColumn = (typeof KNOWN_COLUMNS)[number];

/**
 * M13-T1 — UI visibility matrix.
 *
 * Each boolean toggles whether the corresponding write affordance is
 * rendered in the UI AND whether the matching server action will accept the
 * call. Default values are conservative — most destructive ops default to
 * `false` so a missing / corrupt config cannot accidentally expose a
 * delete button or accept a delete action.
 *
 * - `canAddRepo`        — show the "添加 repo" affordances and admit
 *                          `addRepoAction`.
 * - `canDeleteRepo`     — show the per-repo Delete button and admit
 *                          `deleteRepoAction`.
 * - `canEditRepoTags`   — show the tag editor in read-write mode and admit
 *                          `updateRepoTagsAction`.
 * - `canEditRepoNotes`  — show the note editor in read-write mode and admit
 *                          `updateRepoNotesAction`.
 * - `canAddTag`         — show the add-tag form inside the taxonomy drawer
 *                          and admit `addTagAction`.
 * - `canDeleteTag`      — show the per-tag delete button and admit
 *                          `deleteTagAction`.
 * - `canManageTaxonomy` — show the taxonomy-manager entry on `/tags` and
 *                          (by extension) the drawer surface. Wire-up of
 *                          in-drawer actions still consults `canAddTag` /
 *                          `canDeleteTag` individually for defence in depth.
 * - `canViewTrash`      — show the "回收站" nav link. (The page itself is
 *                          not additionally gated — a user who types
 *                          `/trash` directly still gets read-only data.)
 * - `canEmptyTrash`     — show the per-row "永久删除" button on each
 *                          trash item. (Restoring is unaffected.)
 *
 * Each field is `.default(...)`-ed at the schema layer so old config files
 * (pre-M13-T1) keep validating; an entirely missing `uiVisibility` block
 * means "use the defaults". The defaults themselves are exposed as
 * `DEFAULT_UI_VISIBILITY` for the helper in `lib/ui-visibility.ts`.
 */
export const DEFAULT_UI_VISIBILITY = {
  canAddRepo: true,        // 入库是核心场景
  canDeleteRepo: false,    // 破坏性
  canEditRepoTags: true,   // 日常动作
  canEditRepoNotes: true,  // 日常动作
  canAddTag: false,        // 低频 + 需谨慎
  canDeleteTag: false,     // 高风险
  canManageTaxonomy: false,
  canViewTrash: true,      // 兜底入口
  canEmptyTrash: false,    // 高风险
} as const;

const UiVisibilitySchema = z
  .object({
    canAddRepo: z.boolean().default(DEFAULT_UI_VISIBILITY.canAddRepo),
    canDeleteRepo: z.boolean().default(DEFAULT_UI_VISIBILITY.canDeleteRepo),
    canEditRepoTags: z.boolean().default(DEFAULT_UI_VISIBILITY.canEditRepoTags),
    canEditRepoNotes: z.boolean().default(DEFAULT_UI_VISIBILITY.canEditRepoNotes),
    canAddTag: z.boolean().default(DEFAULT_UI_VISIBILITY.canAddTag),
    canDeleteTag: z.boolean().default(DEFAULT_UI_VISIBILITY.canDeleteTag),
    canManageTaxonomy: z.boolean().default(DEFAULT_UI_VISIBILITY.canManageTaxonomy),
    canViewTrash: z.boolean().default(DEFAULT_UI_VISIBILITY.canViewTrash),
    canEmptyTrash: z.boolean().default(DEFAULT_UI_VISIBILITY.canEmptyTrash),
  })
  .transform((v) => v as Record<keyof typeof DEFAULT_UI_VISIBILITY, boolean>);

export type UiVisibility = Record<keyof typeof DEFAULT_UI_VISIBILITY, boolean>;

/**
 * IF-26-01 — RSS feed configuration. Two fields:
 *   - `enabled`: master switch; `false` → `/feed.xml` 404 + header icon hidden.
 *   - `actions`: allowed audit actions to publish. Defaults to `['addRepo']`
 *     so the user's most common event ("I just added a repo") is the only
 *     one that lands in the feed out of the box. Other actions are opt-in.
 *
 * Items intentionally don't carry notes / readme / description — see the
 * privacy boundary in `lib/rss.ts`.
 */
export const DEFAULT_RSS_CONFIG = {
  enabled: true,
  actions: ['addRepo'],
} as const;

const AuditActionSchema = z.enum([
  'addRepo',
  'deleteRepo',
  'restoreRepo',
  'purgeRepo',
  'updateRepoTags',
  'updateRepoNotes',
  'updateRepoStatus',
  'refreshRepo',
  'reSuggestTags',
  'batchAutoTag',
  'addTag',
  'deleteTag',
  'moveTag',
  'updateTagNote',
  'fixMisbucketedTags',
]);

const RssConfigSchema = z.object({
  enabled: z.boolean().default(DEFAULT_RSS_CONFIG.enabled),
  // `.default(...)` applies when the field is missing; if the user sets it to
  // an empty array that's their explicit choice (no actions → empty feed).
  actions: z.array(AuditActionSchema).default([...DEFAULT_RSS_CONFIG.actions]),
});

export type RssConfig = z.infer<typeof RssConfigSchema>;

export const ConfigSchema = z.object({
  schemaVersion: z.literal(1),
  theme: Theme,
  defaultSort: z.object({
    by: z.string().min(1),
    order: z.enum(['asc', 'desc']),
  }),
  columnsVisible: z.array(z.enum(KNOWN_COLUMNS)),
  // `.default({})` on the entire block (combined with the per-field
  // `.default(...)` inside `UiVisibilitySchema`) means a pre-M13-T1
  // config that omits `uiVisibility` still validates — every field
  // picks up its default from `DEFAULT_UI_VISIBILITY`.
  uiVisibility: UiVisibilitySchema.default({ ...DEFAULT_UI_VISIBILITY }),
  // IF-26-01 — RSS feed toggle + actions filter. See `DEFAULT_RSS_CONFIG`.
  rss: RssConfigSchema.default({ ...DEFAULT_RSS_CONFIG, actions: [...DEFAULT_RSS_CONFIG.actions] }),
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
  columnsVisible: ['stars', 'shape', 'modality', 'task', 'domain', 'industry', 'status', 'priority', 'fetchedAt'],
  uiVisibility: { ...DEFAULT_UI_VISIBILITY },
  rss: { ...DEFAULT_RSS_CONFIG, actions: [...DEFAULT_RSS_CONFIG.actions] },
};

/* ────────────────────────────────────────────────────────────────────────── */
/*  Load                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

let cache: { mtimeMs: number; data: AppConfig } | null = null;
let overrideCache: { mtimeMs: number | null; data: unknown } | null = null;

/**
 * Load and validate the SHIPPED `data/config.json` (ROOT). This is the base
 * layer of the effective-config read chain — see `loadConfig` for the merge.
 *
 * Behavior:
 * - **Missing file** → returns `DEFAULT_CONFIG` (no throw). The file is
 *   optional; the app boots fine without it.
 * - **Corrupt JSON** → throws `Error` with a message that includes the path
 *   and the JSON.parse error (so the user can fix their file).
 * - **Schema mismatch** → throws with a Zod-issues-formatted message.
 *
 * The result is cached by the file's `mtimeMs` so a server-rendered page
 * doesn't re-parse on every render. Call `clearConfigCache()` after writing.
 */
export async function loadRootConfig(): Promise<AppConfig> {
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

/**
 * Read the USER_ROOT override object (`$USER_ROOT/config.json`) as raw,
 * loosely-typed JSON. Returns `null` when the file is absent OR unparseable —
 * a broken override must never crash the app (`mergeEffectiveConfig` treats
 * `null` as "no override"). Note this same file also carries UserConfig keys
 * (locale / themePreset, IF-10-07); those are ignored by the AppConfig merge.
 */
async function loadUserOverride(): Promise<unknown> {
  const abs = userConfigAbsolutePath();
  let stat;
  try {
    stat = await fs.stat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      overrideCache = { mtimeMs: null, data: null };
      return null;
    }
    throw err;
  }

  if (overrideCache && overrideCache.mtimeMs === stat.mtimeMs) {
    return overrideCache.data;
  }

  const raw = await fs.readFile(abs, 'utf8');
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Malformed override — ignore rather than crash the whole app. (The
    // locale loader in lib/user-config.ts surfaces its own parse error.)
    parsed = null;
  }
  overrideCache = { mtimeMs: stat.mtimeMs, data: parsed };
  return parsed;
}

/**
 * Load the EFFECTIVE config = shipped ROOT defaults with the USER_ROOT
 * override merged on top (IF-18-01 / UC-15-01). Every existing caller
 * (`app/layout.tsx`, `lib/ui-visibility.ts`, server actions) gets the merged
 * result transparently — the override read chain lives entirely here.
 */
export async function loadConfig(): Promise<AppConfig> {
  const base = await loadRootConfig();
  const override = await loadUserOverride();
  return mergeEffectiveConfig(base, override);
}

/** Drop the in-process caches (tests + the dev hot-reload path). */
export function clearConfigCache(): void {
  cache = null;
  overrideCache = null;
}
