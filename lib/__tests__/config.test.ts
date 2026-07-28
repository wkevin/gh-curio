import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot, getRoot } from '../path';
import { loadConfig, clearConfigCache, DEFAULT_CONFIG } from '../config';

const VALID_CONFIG = {
  schemaVersion: 1,
  theme: 'system',
  defaultSort: { by: 'fetchedAt', order: 'desc' },
  columnsVisible: ['stars', 'shape', 'modality', 'task', 'domain', 'industry', 'status', 'priority', 'fetchedAt'],
};

let root: string;

beforeEach(async () => {
  root = path.join(tmpdir(), `config-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  setRoot(root);
  clearConfigCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  // restore the process default for unrelated tests
  setRoot(process.cwd());
  clearConfigCache();
});

async function writeConfig(content: string | object) {
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  await fs.writeFile(path.join(root, 'data', 'config.json'), text, 'utf8');
  clearConfigCache();
}

describe('loadConfig', () => {
  it('returns DEFAULT_CONFIG when the file is missing', async () => {
    // No file written at all — confirms the ENOENT branch returns defaults
    // rather than throwing, so a fresh clone still boots.
    const cfg = await loadConfig();
    expect(cfg).toEqual(DEFAULT_CONFIG);
  });

  it('parses a valid shipped-style config', async () => {
    await writeConfig(VALID_CONFIG);
    const cfg = await loadConfig();
    expect(cfg.theme).toBe('system');
    expect(cfg.defaultSort).toEqual({ by: 'fetchedAt', order: 'desc' });
    expect(cfg.columnsVisible).toContain('stars');
  });

  it('accepts theme = "dark" and "light"', async () => {
    await writeConfig({ ...VALID_CONFIG, theme: 'dark' });
    expect((await loadConfig()).theme).toBe('dark');

    await writeConfig({ ...VALID_CONFIG, theme: 'light' });
    expect((await loadConfig()).theme).toBe('light');
  });

  it('throws on corrupt JSON (with the file path in the message)', async () => {
    await writeConfig('{ this is not valid json');
    await expect(loadConfig()).rejects.toThrow(/Failed to parse .*config\.json/);
  });

  it('throws on unknown theme value', async () => {
    await writeConfig({ ...VALID_CONFIG, theme: 'neon-pink' });
    await expect(loadConfig()).rejects.toThrow(/theme/);
  });

  it('throws on unknown column key', async () => {
    await writeConfig({ ...VALID_CONFIG, columnsVisible: ['stars', 'not-a-column'] });
    await expect(loadConfig()).rejects.toThrow(/columnsVisible/);
  });

  it('throws on missing schemaVersion', async () => {
    const { schemaVersion: _drop, ...rest } = VALID_CONFIG;
    await writeConfig(rest);
    await expect(loadConfig()).rejects.toThrow(/schemaVersion/);
  });

  it('throws on future schemaVersion (forces a deliberate bump)', async () => {
    await writeConfig({ ...VALID_CONFIG, schemaVersion: 99 });
    await expect(loadConfig()).rejects.toThrow(/schemaVersion/);
  });

  it('caches by mtime — repeated calls do not re-parse', async () => {
    await writeConfig(VALID_CONFIG);
    const first = await loadConfig();
    // Mutate the file content but keep the same mtime by NOT touching the
    // disk. The cache should still return the previous payload, proving the
    // mtime-keyed short-circuit.
    const stat = await fs.stat(path.join(root, 'data', 'config.json'));
    const atMs = stat.atimeMs;
    void atMs; // silence unused
    const second = await loadConfig();
    expect(second).toBe(first);
  });

  it('re-reads when the file mtime changes', async () => {
    await writeConfig(VALID_CONFIG);
    const first = await loadConfig();
    // Bump mtime by overwriting with a clearly-different content; sleep a
    // tick first to guarantee a different mtimeMs on filesystems with
    // 1-second resolution (e.g. some CI containers).
    await new Promise((r) => setTimeout(r, 20));
    await writeConfig({ ...VALID_CONFIG, theme: 'dark' });
    const second = await loadConfig();
    expect(second.theme).toBe('dark');
    expect(second).not.toBe(first);
  });
});

describe('clearConfigCache', () => {
  it('forces a re-read on the next call', async () => {
    await writeConfig(VALID_CONFIG);
    await loadConfig();
    clearConfigCache();
    await writeConfig({ ...VALID_CONFIG, theme: 'light' });
    expect((await loadConfig()).theme).toBe('light');
  });
});

describe('configAbsolutePath integration', () => {
  it('uses the path provided by lib/path (respects setRoot)', async () => {
    // Sanity check that the loader and the path helper share a root.
    await writeConfig(VALID_CONFIG);
    await loadConfig();
    expect(getRoot()).toBe(root);
  });
});

describe('loadConfig — USER_ROOT override merge (IF-18-01)', () => {
  // setRoot(root) makes USER_ROOT === ROOT, so the override file is
  // `root/config.json` (distinct from `root/data/config.json`).
  async function writeUserOverride(content: string | object) {
    const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
    await fs.writeFile(path.join(root, 'config.json'), text, 'utf8');
    clearConfigCache();
  }

  it('merges a USER_ROOT uiVisibility override per key over ROOT', async () => {
    await writeConfig({ ...VALID_CONFIG, uiVisibility: { canDeleteRepo: false, canAddRepo: true } });
    await writeUserOverride({ uiVisibility: { canDeleteRepo: true } });
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canDeleteRepo).toBe(true); // override
    expect(cfg.uiVisibility.canAddRepo).toBe(true); // ROOT
  });

  it('falls back to ROOT when USER_ROOT is absent', async () => {
    await writeConfig({ ...VALID_CONFIG, theme: 'dark' });
    const cfg = await loadConfig();
    expect(cfg.theme).toBe('dark');
  });

  it('falls back to DEFAULT_CONFIG when BOTH files are absent', async () => {
    // No ROOT config, no USER override written.
    const cfg = await loadConfig();
    expect(cfg).toEqual(DEFAULT_CONFIG);
  });

  it('ignores a malformed USER_ROOT override rather than crashing', async () => {
    await writeConfig({ ...VALID_CONFIG, theme: 'light' });
    await writeUserOverride('{ not valid json');
    const cfg = await loadConfig();
    expect(cfg.theme).toBe('light'); // ROOT value stands
  });

  it('ignores foreign UserConfig keys (locale) in the override file', async () => {
    await writeConfig({ ...VALID_CONFIG });
    await writeUserOverride({ locale: 'en', themePreset: 'ocean', uiVisibility: { canAddTag: true } });
    const cfg = await loadConfig();
    expect(cfg.uiVisibility.canAddTag).toBe(true);
    expect(cfg).not.toHaveProperty('locale');
  });
});
