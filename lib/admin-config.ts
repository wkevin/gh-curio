/**
 * M13-T2 — admin-only write helper for `data/config.json`.
 *
 * Tunnels the per-key `updateUiVisibilityAction` through a single
 * helper that:
 *
 *   1. Reads the current config (via `loadConfig` + cache, so the
 *      mtime-keyed cache is honoured on read).
 *   2. Holds a `proper-lockfile` lock on `config.json` for the
 *      critical section so concurrent toggles serialize.
 *   3. Writes the merged config to disk via `atomicWrite` (tmp file +
 *      rename), so a process crash mid-write cannot leave a half-
 *      baked config on disk.
 *   4. Calls `clearConfigCache()` so the in-process mtime cache
 *      drops its stale entry — the next `loadConfig()` call sees the
 *      new file.
 *
 * Why not just `loadConfig → patch → atomicWrite`?
 *
 *   Because the load happens BEFORE the lock is acquired, two
 *   concurrent writers can both observe the same "current" state and
 *   both write back, losing one update. Wrapping the load + patch +
 *   write in the lock closes that race.
 */
import { z } from 'zod';
import {
  clearConfigCache,
  ConfigSchema,
  DEFAULT_CONFIG,
  DEFAULT_UI_VISIBILITY,
  type AppConfig,
  type UiVisibility,
} from './config';
import { atomicWrite } from './frontmatter';
import { configAbsolutePath } from './path';
import { withFileLock } from './lock';

/**
 * Per-field schema for partial updates — the action layer only ever
 * passes a single key + boolean. Keeping this separate means a typo
 * in `key` fails at parse time, not after a `data/config.json` write.
 */
export const UiVisibilityFieldSchema = z.object({
  key: z.enum(
    Object.keys(DEFAULT_UI_VISIBILITY) as [keyof UiVisibility, ...Array<keyof UiVisibility>],
  ),
  value: z.boolean(),
});

export type UiVisibilityField = z.infer<typeof UiVisibilityFieldSchema>;

/**
 * Atomic, locked merge + write of the uiVisibility block. Other
 * blocks (`theme`, `defaultSort`, `columnsVisible`) are preserved
 * verbatim.
 *
 * @throws {Error} if the merged config fails Zod validation. The
 *         caller (action layer) maps that to a user-facing message.
 */
export async function setUiVisibilityField(
  field: UiVisibilityField,
): Promise<UiVisibility> {
  const abs = configAbsolutePath();
  return withFileLock(abs, async () => {
    // Read current state INSIDE the lock so we don't race another writer
    // who already merged their change. `fs.readFileSync` would be fine
    // here, but the async variant keeps the function consistent with the
    // rest of the codebase.
    const fs = await import('node:fs/promises');
    const raw = await fs.readFile(abs, 'utf8').catch((err) => {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    });

    let next: AppConfig;
    if (raw === null) {
      // No file yet — start from the shipped defaults.
      next = {
        ...DEFAULT_CONFIG,
        uiVisibility: {
          ...DEFAULT_UI_VISIBILITY,
          [field.key]: field.value,
        },
      };
    } else {
      const parsed = ConfigSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        throw new Error(
          `config.json failed schema validation: ${parsed.error.issues
            .map((i: { path: Array<string | number>; message: string }) => `${i.path.join('.') || '<root>'}: ${i.message}`)
            .join('; ')}`,
        );
      }
      next = {
        ...parsed.data,
        uiVisibility: {
          ...parsed.data.uiVisibility,
          [field.key]: field.value,
        },
      };
    }

    await atomicWrite(abs, JSON.stringify(next, null, 2) + '\n');
    clearConfigCache();
    return next.uiVisibility;
  });
}

/**
 * Restore the uiVisibility block to the per-field defaults declared
 * in `DEFAULT_UI_VISIBILITY`. Mirrors `setUiVisibilityField`'s
 * lock + atomic-write contract.
 */
export async function restoreUiVisibilityDefaults(): Promise<UiVisibility> {
  const abs = configAbsolutePath();
  return withFileLock(abs, async () => {
    const fs = await import('node:fs/promises');
    const raw = await fs.readFile(abs, 'utf8').catch((err) => {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    });

    let next: AppConfig;
    if (raw === null) {
      next = {
        ...DEFAULT_CONFIG,
        uiVisibility: { ...DEFAULT_UI_VISIBILITY },
      };
    } else {
      const parsed = ConfigSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        throw new Error(
          `config.json failed schema validation: ${parsed.error.issues
            .map((i: { path: Array<string | number>; message: string }) => `${i.path.join('.') || '<root>'}: ${i.message}`)
            .join('; ')}`,
        );
      }
      next = {
        ...parsed.data,
        uiVisibility: { ...DEFAULT_UI_VISIBILITY },
      };
    }

    await atomicWrite(abs, JSON.stringify(next, null, 2) + '\n');
    clearConfigCache();
    return next.uiVisibility;
  });
}
