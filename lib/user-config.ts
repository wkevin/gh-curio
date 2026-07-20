import { z } from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { userConfigAbsolutePath } from './path';
import { atomicWrite } from './frontmatter';
import { withFileLock } from './lock';
import { friendlyActionError } from './friendly-error';
import { THEME_PRESETS } from './theme-presets';

/**
 * IF-10-07 — USER-level config (lives under $USER_ROOT/config.json).
 *
 * Distinct from `lib/config.ts` which loads the SHIPPED `data/config.json`
 * (taxonomy / visibility defaults etc.). USER_ROOT is gitignored, so
 * per-user settings (locale, future per-user toggles) live here.
 *
 * Mirrors `lib/config.ts`'s mtime-keyed cache + missing-file defaults.
 * Writes go through `atomicWrite` so a half-written config never lands
 * (the upgrade requirement under IF-10-07: rollback on failure is
 * implicit in atomicWrite's tmp+rename contract).
 */

export const Locale = z.enum(['zh', 'en']);
export type Locale = z.infer<typeof Locale>;

/**
 * UC-07-05 — theme preset. Reuses `THEME_PRESETS` from `lib/theme-presets.ts`
 * so the schema and the runtime dropdown can never drift.
 */
export const ThemePreset = z.enum(THEME_PRESETS);
export type ThemePreset = z.infer<typeof ThemePreset>;

export const UserConfigSchema = z.object({
  locale: Locale.default('zh'),
  themePreset: ThemePreset.default('default'),
  /**
   * UC-04-08 — admin-mode opt-in. When `true`, `addRepoAction` will
   * auto-apply the LLM top-1 tag of each dim to a freshly-added repo
   * (only when no existing tags + admin permissions allow it). Default
   * `false` preserves the existing flow: tag suggestions stay in the
   * detail-page review UI.
   *
   * Marked `.optional()` so pre-v0.5 test fixtures (which don't yet
   * include the field) keep compiling — Zod's `default(false)` still
   * applies at parse time.
   */
  isAutoApplyTop1Tags: z.boolean().default(false).optional(),
});

export type UserConfig = z.infer<typeof UserConfigSchema>;

export const DEFAULT_USER_CONFIG: UserConfig = {
  locale: 'zh',
  themePreset: 'default',
  isAutoApplyTop1Tags: false,
};

let cache: { mtimeMs: number | null; data: UserConfig } | null = null;

/**
 * Load the user's config. Returns `DEFAULT_USER_CONFIG` if the file is
 * missing; throws on JSON.parse / schema errors so a typo'd file
 * surfaces rather than silently falling back (the user can edit the
 * file; better to make the mistake visible than to mask it).
 */
export async function loadUserConfig(): Promise<UserConfig> {
  const abs = userConfigAbsolutePath();
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return DEFAULT_USER_CONFIG;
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

  const result = UserConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid user config at ${abs}: ${result.error.issues
        .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
        .join('; ')}`,
    );
  }

  cache = { mtimeMs: stat.mtimeMs, data: result.data };
  return result.data;
}

/**
 * Save the user's config atomically. The previous content (if any) is
 * read first so callers can detect failure and roll back — though
 * `atomicWrite` already ensures we either have the new content or the
 * old one (never half-written), so the "rollback" here is about the
 * in-memory state being marked invalid rather than about reverting the
 * on-disk file (see IF-10-07 upgrade).
 */
export async function saveUserConfig(next: UserConfig): Promise<void> {
  // Validate before writing — schema rejects unknown locales.
  const parsed = UserConfigSchema.parse(next);
  const abs = userConfigAbsolutePath();
  // Make sure parent exists (USER_ROOT may not have been initialised yet).
  await fs.mkdir(path.dirname(abs), { recursive: true });
  // Read-modify-write under the file lock, preserving any FOREIGN keys the
  // admin-config writer (IF-18-01) may have put in the same file
  // (`uiVisibility` / `defaultSort` / etc.). Without this merge, changing the
  // locale would silently wipe the admin's uiVisibility override.
  await withFileLock(abs, async () => {
    let existing: Record<string, unknown> = {};
    const raw = await fs.readFile(abs, 'utf8').catch((err) => {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    });
    if (raw !== null) {
      try {
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          existing = obj as Record<string, unknown>;
        }
      } catch {
        // Corrupt file — start from the validated UserConfig alone rather
        // than throwing here (the loader surfaces the parse error on read).
      }
    }
    await atomicWrite(abs, JSON.stringify({ ...existing, ...parsed }, null, 2) + '\n');
  });
  // Invalidate the cache so the next read picks up the new file.
  cache = null;
}

/** Drop the in-process cache (tests + the dev hot-reload path). */
export function clearUserConfigCache(): void {
  cache = null;
}

/**
 * Best-effort setter that swallows errors and returns a translated
 * message suitable for showing in the UI. Use this from the locale
 * server action — `friendlyActionError` already maps raw SDK errors
 * (file not found, permission denied, etc.) into Chinese copy.
 *
 * @returns `null` on success, or a Chinese error message on failure.
 */
export async function trySaveUserConfig(next: UserConfig): Promise<string | null> {
  try {
    await saveUserConfig(next);
    return null;
  } catch (e) {
    return friendlyActionError(e);
  }
}