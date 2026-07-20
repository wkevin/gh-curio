/**
 * M13-T2 / IF-18-01 — tests for the `lib/admin-config.ts` writer.
 *
 * IF-18-01 moved the write target from the shipped `$ROOT/data/config.json`
 * to the gitignored per-user `$USER_ROOT/config.json` override. These tests
 * pin the double-file contract:
 *
 *   - a toggle lands in USER_ROOT and NEVER dirties ROOT `data/config.json`;
 *   - loadConfig() reflects the merged (ROOT + override) result;
 *   - an override survives a ROOT default change (upgrade simulation) —
 *     untouched keys still follow ROOT;
 *   - foreign UserConfig keys (locale / themePreset) in the same file are
 *     preserved across a uiVisibility write;
 *   - `restoreUiVisibilityDefaults` DROPS the override → effective falls back
 *     to ROOT, keeping foreign keys;
 *   - concurrent writes serialise through `withFileLock` (no torn file).
 *
 * `setRoot(tmp)` points BOTH ROOT and USER_ROOT at the tmp dir, so
 * `data/config.json` (ROOT) and `config.json` (USER_ROOT) are distinct files
 * inside the same tmp root.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import { clearConfigCache, loadConfig, DEFAULT_UI_VISIBILITY } from '../config';
import { restoreUiVisibilityDefaults, setUiVisibilityField } from '../admin-config';

const BASE_CONFIG = {
  schemaVersion: 1 as const,
  theme: 'system' as const,
  defaultSort: { by: 'fetchedAt', order: 'desc' as const },
  columnsVisible: [
    'stars',
    'shape',
    'modality',
    'task',
    'domain',
    'status',
    'priority',
    'fetchedAt',
  ] as const,
};

let root: string;
const rootConfigPath = () => path.join(root, 'data', 'config.json');
const userConfigPath = () => path.join(root, 'config.json');

beforeEach(async () => {
  root = path.join(tmpdir(), `admin-cfg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  setRoot(root);
  clearConfigCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  setRoot(process.cwd());
  clearConfigCache();
});

async function writeRootConfig(content: object): Promise<void> {
  await fs.writeFile(rootConfigPath(), JSON.stringify(content, null, 2), 'utf8');
  clearConfigCache();
}
async function writeUserConfig(content: object): Promise<void> {
  await fs.writeFile(userConfigPath(), JSON.stringify(content, null, 2), 'utf8');
  clearConfigCache();
}
async function readJson(p: string): Promise<Record<string, unknown>> {
  return JSON.parse(await fs.readFile(p, 'utf8'));
}

describe('setUiVisibilityField', () => {
  it('writes to USER_ROOT and never dirties ROOT data/config.json', async () => {
    await writeRootConfig({ ...BASE_CONFIG });
    const before = await fs.readFile(rootConfigPath(), 'utf8');

    const result = await setUiVisibilityField({ key: 'canDeleteRepo', value: true });
    expect(result.canDeleteRepo).toBe(true);

    // ROOT config byte-for-byte unchanged.
    expect(await fs.readFile(rootConfigPath(), 'utf8')).toBe(before);
    // USER_ROOT override now carries only the toggled key.
    const override = await readJson(userConfigPath());
    expect(override.uiVisibility).toEqual({ canDeleteRepo: true });

    // Effective config reflects the override; untouched keys stay ROOT/default.
    clearConfigCache();
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canDeleteRepo).toBe(true);
    expect(cfg.uiVisibility.canAddRepo).toBe(DEFAULT_UI_VISIBILITY.canAddRepo);
    expect(cfg.theme).toBe('system');
  });

  it('creates the USER_ROOT override when neither file exists', async () => {
    const result = await setUiVisibilityField({ key: 'canAddTag', value: true });
    expect(result.canAddTag).toBe(true);
    // ROOT still absent.
    await expect(fs.stat(rootConfigPath())).rejects.toMatchObject({ code: 'ENOENT' });

    clearConfigCache();
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canAddTag).toBe(true);
    expect(cfg.theme).toBe('system'); // DEFAULT_CONFIG fills the base.
  });

  it('override survives a ROOT default change (git pull upgrade sim)', async () => {
    await writeRootConfig({ ...BASE_CONFIG, uiVisibility: { canAddRepo: true } });
    await setUiVisibilityField({ key: 'canDeleteRepo', value: true });

    // Simulate an upgrade flipping a DIFFERENT default in ROOT.
    await writeRootConfig({ ...BASE_CONFIG, uiVisibility: { canAddRepo: false } });

    clearConfigCache();
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canDeleteRepo).toBe(true); // from override
    expect(cfg.uiVisibility.canAddRepo).toBe(false); // untouched → new ROOT default
  });

  it('preserves foreign UserConfig keys (locale) in the same file', async () => {
    await writeUserConfig({ locale: 'en', themePreset: 'ocean' });
    await setUiVisibilityField({ key: 'canDeleteRepo', value: true });

    const override = await readJson(userConfigPath());
    expect(override.locale).toBe('en');
    expect(override.themePreset).toBe('ocean');
    expect(override.uiVisibility).toEqual({ canDeleteRepo: true });
  });
});

describe('restoreUiVisibilityDefaults', () => {
  it('drops the override so effective falls back to ROOT, keeping foreign keys', async () => {
    // ROOT ships canDeleteRepo=true; user overrides to false; then restores.
    await writeRootConfig({ ...BASE_CONFIG, uiVisibility: { canDeleteRepo: true } });
    await writeUserConfig({ locale: 'en', uiVisibility: { canDeleteRepo: false } });

    const result = await restoreUiVisibilityDefaults();
    expect(result.canDeleteRepo).toBe(true); // back to ROOT shipped value

    const override = await readJson(userConfigPath());
    expect(override.uiVisibility).toBeUndefined(); // override removed
    expect(override.locale).toBe('en'); // foreign key preserved

    clearConfigCache();
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canDeleteRepo).toBe(true);
  });
});

describe('concurrent writes', () => {
  it('serialises overlapping updates through withFileLock — no garbled files', async () => {
    await writeRootConfig({ ...BASE_CONFIG });

    const writes = await Promise.all([
      setUiVisibilityField({ key: 'canAddRepo', value: false }),
      setUiVisibilityField({ key: 'canDeleteRepo', value: true }),
    ]);

    clearConfigCache();
    const cfg = await loadConfig();

    expect(writes[0].canAddRepo).toBe(false);
    expect(writes[1].canDeleteRepo).toBe(true);
    // Both keys survive because each writer preserves the other's key.
    expect(cfg.uiVisibility.canAddRepo).toBe(false);
    expect(cfg.uiVisibility.canDeleteRepo).toBe(true);

    const raw = await fs.readFile(userConfigPath(), 'utf8');
    expect(() => JSON.parse(raw)).not.toThrow();
  });
});
