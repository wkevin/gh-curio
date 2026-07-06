/**
 * M13-T2 — smoke tests for the `lib/admin-config.ts` writer.
 *
 * The deep dive on lock atomicity is covered by `lock.test.ts`; here
 * we just exercise the highest-risk paths:
 *
 *   - Round-trip: write → loadConfig reflects the new value.
 *   - Defaults restore: `restoreUiVisibilityDefaults` returns the
 *     matrix to the per-field defaults declared in
 *     `DEFAULT_UI_VISIBILITY`, leaving the rest of `config.json`
 *     intact (theme, defaultSort, columnsVisible).
 *   - Missing file: writes a fresh defaults-only config.
 *   - Lock serialisation: two simultaneous writes end up with one of
 *     the two values, never an interleaved/garbled record.
 *
 * These tests share the same temp-dir-per-test pattern as
 * `config.test.ts` and `ui-visibility.test.ts`.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import {
  clearConfigCache,
  loadConfig,
  DEFAULT_UI_VISIBILITY,
} from '../config';
import {
  restoreUiVisibilityDefaults,
  setUiVisibilityField,
} from '../admin-config';

const BASE_CONFIG = {
  schemaVersion: 1 as const,
  theme: 'system' as const,
  defaultSort: { by: 'fetchedAt', order: 'desc' as const },
  columnsVisible: [
    'stars',
    'shape',
    'modality',
    'task',
    'domain-app',
    'status',
    'priority',
    'fetchedAt',
  ] as const,
};

let root: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `admin-cfg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  setRoot(root);
  clearConfigCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  setRoot(process.cwd());
  clearConfigCache();
});

async function writeConfig(content: object): Promise<void> {
  await fs.writeFile(
    path.join(root, 'data', 'config.json'),
    JSON.stringify(content, null, 2),
    'utf8',
  );
  clearConfigCache();
}

describe('setUiVisibilityField', () => {
  it('writes the merged uiVisibility block and reflects on next loadConfig()', async () => {
    await writeConfig({ ...BASE_CONFIG });
    const result = await setUiVisibilityField({
      key: 'canDeleteRepo',
      value: true,
    });
    expect(result.canDeleteRepo).toBe(true);

    // On-disk config also picks up the change.
    clearConfigCache();
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canDeleteRepo).toBe(true);
    // Other fields keep their defaults.
    expect(cfg.uiVisibility.canAddRepo).toBe(DEFAULT_UI_VISIBILITY.canAddRepo);
    expect(cfg.uiVisibility.canViewTrash).toBe(DEFAULT_UI_VISIBILITY.canViewTrash);
    // Other config blocks untouched.
    expect(cfg.theme).toBe('system');
    expect(cfg.defaultSort).toEqual({ by: 'fetchedAt', order: 'desc' });
  });

  it('creates a defaults-only config file when none exists', async () => {
    // No writeConfig() call — the file should not exist.
    const result = await setUiVisibilityField({
      key: 'canAddTag',
      value: true,
    });
    expect(result.canAddTag).toBe(true);

    clearConfigCache();
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canAddTag).toBe(true);
    // Schema-required fields get filled by the defaults.
    expect(cfg.theme).toBe('system');
  });
});

describe('restoreUiVisibilityDefaults', () => {
  it('resets the matrix while preserving other config blocks', async () => {
    await writeConfig({
      ...BASE_CONFIG,
      theme: 'dark',
      defaultSort: { by: 'stars', order: 'asc' },
      uiVisibility: {
        canAddRepo: false,
        canDeleteRepo: true,
        canEditRepoTags: false,
        canEditRepoNotes: false,
        canAddTag: true,
        canDeleteTag: true,
        canManageTaxonomy: true,
        canViewTrash: true,
        canEmptyTrash: true,
      },
    });

    const result = await restoreUiVisibilityDefaults();
    expect(result).toEqual(DEFAULT_UI_VISIBILITY);

    clearConfigCache();
    const cfg = await loadConfig();
    expect(cfg.uiVisibility).toEqual(DEFAULT_UI_VISIBILITY);
    // Non-visibility blocks preserved.
    expect(cfg.theme).toBe('dark');
    expect(cfg.defaultSort).toEqual({ by: 'stars', order: 'asc' });
  });
});

describe('concurrent writes', () => {
  it('serialises overlapping updates through withFileLock — no garbled files', async () => {
    await writeConfig({ ...BASE_CONFIG });

    // Two updates racing for the lock. Both should land; the final
    // file content reflects ONE of the two writes (not a torn merge).
    const writes = await Promise.all([
      setUiVisibilityField({ key: 'canAddRepo', value: false }),
      setUiVisibilityField({ key: 'canDeleteRepo', value: true }),
    ]);

    clearConfigCache();
    const cfg = await loadConfig();

    // Both writes returned the matrix they wrote themselves (each
    // helper returns the full block AFTER its write completes).
    expect(writes[0].canAddRepo).toBe(false);
    expect(writes[1].canDeleteRepo).toBe(true);

    // The on-disk file is either:
    //   - canAddRepo=false AND canDeleteRepo=true (writer B was last), OR
    //   - canAddRepo=false AND canDeleteRepo=true (writer A didn't
    //     touch canDeleteRepo, so its file carried the same value
    //     writer B then read & preserved).
    //
    // Importantly, the file is NOT a torn merge where one field was
    // half-written or the JSON truncated.
    expect(cfg.uiVisibility.canAddRepo).toBe(false);
    expect(cfg.uiVisibility.canDeleteRepo).toBe(true);

    // Sanity: the file is valid JSON end-to-end.
    const raw = await fs.readFile(path.join(root, 'data', 'config.json'), 'utf8');
    expect(() => JSON.parse(raw)).not.toThrow();
  });
});
