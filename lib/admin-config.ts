/**
 * M13-T2 / IF-18-01 — admin-only writer for the `uiVisibility` matrix.
 *
 * Writes go to `$USER_ROOT/config.json` (the gitignored per-user override
 * file, IF-18-01) — NOT the shipped `$ROOT/data/config.json`. A `git pull`
 * upgrade therefore never clobbers the admin's toggles, and the admin's
 * toggles never dirty the checked-in defaults.
 *
 * The override file is a LOOSE JSON object that may also carry unrelated
 * UserConfig keys (`locale` / `themePreset`, IF-10-07). Both this writer and
 * `lib/user-config.ts:saveUserConfig` do read-modify-write under the SAME
 * file lock, preserving each other's keys. We store only the `uiVisibility`
 * fields the admin actually toggled (a partial block); `mergeEffectiveConfig`
 * layers them over the ROOT defaults per key, so a later default change in
 * ROOT still reaches the untouched keys.
 *
 * The returned `UiVisibility` is the EFFECTIVE full block (ROOT base + the
 * partial override) so the admin UI reflects the live state.
 */
import { z } from 'zod';
import {
  clearConfigCache,
  loadRootConfig,
  DEFAULT_UI_VISIBILITY,
  type UiVisibility,
} from './config';
import { atomicWrite } from './frontmatter';
import { userConfigAbsolutePath } from './path';
import { withFileLock } from './lock';

/**
 * Per-field schema for partial updates — the action layer only ever
 * passes a single key + boolean. Keeping this separate means a typo
 * in `key` fails at parse time, not after a write.
 */
export const UiVisibilityFieldSchema = z.object({
  key: z.enum(
    Object.keys(DEFAULT_UI_VISIBILITY) as [keyof UiVisibility, ...Array<keyof UiVisibility>],
  ),
  value: z.boolean(),
});

export type UiVisibilityField = z.infer<typeof UiVisibilityFieldSchema>;

/**
 * Read the override file as a loose object under the lock. ENOENT → `{}`.
 * A present-but-corrupt file THROWS (mirrors the old behaviour: a typo in
 * the config should be visible, not silently overwritten — which would also
 * wipe the user's locale).
 */
async function readOverrideObject(abs: string): Promise<Record<string, unknown>> {
  const fs = await import('node:fs/promises');
  const raw = await fs.readFile(abs, 'utf8').catch((err) => {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  });
  if (raw === null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `${abs} is not valid JSON: ${(err as Error).message}. Fix or delete the file.`,
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${abs} must contain a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

async function writeOverrideObject(abs: string, obj: Record<string, unknown>): Promise<void> {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await atomicWrite(abs, JSON.stringify(obj, null, 2) + '\n');
}

/**
 * Set a single `uiVisibility` field in the USER_ROOT override, preserving
 * every other key in the file (including unrelated UserConfig fields).
 *
 * @returns the effective full `uiVisibility` (ROOT base + partial override).
 */
export async function setUiVisibilityField(
  field: UiVisibilityField,
): Promise<UiVisibility> {
  const parsed = UiVisibilityFieldSchema.parse(field);
  const abs = userConfigAbsolutePath();
  return withFileLock(abs, async () => {
    const existing = await readOverrideObject(abs);
    const prevUi =
      existing.uiVisibility && typeof existing.uiVisibility === 'object'
        ? (existing.uiVisibility as Record<string, unknown>)
        : {};
    const nextUi = { ...prevUi, [parsed.key]: parsed.value };
    await writeOverrideObject(abs, { ...existing, uiVisibility: nextUi });
    clearConfigCache();

    const base = await loadRootConfig();
    return { ...base.uiVisibility, ...(nextUi as Partial<UiVisibility>) };
  });
}

/**
 * Restore defaults = DROP the user's `uiVisibility` override so the effective
 * matrix falls back to the shipped ROOT config (per-key). Preserves the rest
 * of the override file (locale / themePreset).
 *
 * @returns the effective `uiVisibility` after the drop (= ROOT base).
 */
export async function restoreUiVisibilityDefaults(): Promise<UiVisibility> {
  const abs = userConfigAbsolutePath();
  return withFileLock(abs, async () => {
    const existing = await readOverrideObject(abs);
    // Drop only the uiVisibility override; keep everything else.
    const { uiVisibility: _dropped, ...rest } = existing;
    void _dropped;
    await writeOverrideObject(abs, rest);
    clearConfigCache();

    const base = await loadRootConfig();
    return { ...base.uiVisibility };
  });
}
