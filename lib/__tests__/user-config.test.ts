import { describe, it, expect, beforeEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  loadUserConfig,
  saveUserConfig,
  clearUserConfigCache,
  DEFAULT_USER_CONFIG,
  trySaveUserConfig,
} from '../user-config';
import { setUserRoot } from '../path';

const TMP_ROOT = path.join(tmpdir(), `gh-curio-user-config-${process.pid}-${Date.now()}`);

beforeEach(async () => {
  setUserRoot(TMP_ROOT);
  clearUserConfigCache();
  await fs.rm(TMP_ROOT, { recursive: true, force: true });
});

describe('loadUserConfig + saveUserConfig', () => {
  it('returns DEFAULT_USER_CONFIG when file missing', async () => {
    const got = await loadUserConfig();
    expect(got).toEqual(DEFAULT_USER_CONFIG);
  });

  it('round-trips locale: zh', async () => {
    await saveUserConfig({ locale: 'zh', themePreset: 'default' });
    clearUserConfigCache();
    const got = await loadUserConfig();
    expect(got.locale).toBe('zh');
  });

  it('round-trips locale: en', async () => {
    await saveUserConfig({ locale: 'en', themePreset: 'default' });
    clearUserConfigCache();
    const got = await loadUserConfig();
    expect(got.locale).toBe('en');
  });

  it('rejects unknown locales at the schema layer', async () => {
    await expect(
      saveUserConfig({ locale: 'fr' as unknown as 'zh', themePreset: 'default' }),
    ).rejects.toThrow();
  });

  it('throws on a corrupt JSON file (rather than silently defaulting)', async () => {
    const cfg = path.join(TMP_ROOT, 'config.json');
    await fs.mkdir(TMP_ROOT, { recursive: true });
    await fs.writeFile(cfg, '{not json', 'utf8');
    await expect(loadUserConfig()).rejects.toThrow(/Failed to parse/);
  });

  it('throws on a schema mismatch', async () => {
    const cfg = path.join(TMP_ROOT, 'config.json');
    await fs.mkdir(TMP_ROOT, { recursive: true });
    await fs.writeFile(cfg, JSON.stringify({ locale: 'klingon' }), 'utf8');
    await expect(loadUserConfig()).rejects.toThrow(/Invalid user config/);
  });

  it('mtime cache invalidation: second load returns the same cached object when mtime unchanged', async () => {
    await saveUserConfig({ locale: 'en', themePreset: 'default' });
    clearUserConfigCache();
    const a = await loadUserConfig();
    // No mtime change in between → the second load should hit the cache
    // and return the SAME object reference (defining behaviour of the
    // mtime-keyed cache, mirroring `lib/config.ts`).
    const cached = await loadUserConfig();
    expect(cached.locale).toBe('en');
    expect(cached).toBe(a);
    // After clearing, a fresh read still returns the persisted value.
    clearUserConfigCache();
    const fresh = await loadUserConfig();
    expect(fresh.locale).toBe('en');
  });

  it('cache invalidates when the file mtime advances (saveUserConfig drops the cache)', async () => {
    await saveUserConfig({ locale: 'en', themePreset: 'default' });
    const first = await loadUserConfig();
    expect(first.locale).toBe('en');
    // saveUserConfig clears the cache, so the next load re-reads.
    await saveUserConfig({ locale: 'zh', themePreset: 'default' });
    const second = await loadUserConfig();
    expect(second.locale).toBe('zh');
  });
});

describe('trySaveUserConfig', () => {
  it('returns null on success', async () => {
    const err = await trySaveUserConfig({ locale: 'en', themePreset: 'default' });
    expect(err).toBeNull();
  });

  it('returns a Chinese message on schema failure (IF-10-07 upgrade rollback path)', async () => {
    const err = await trySaveUserConfig({ locale: 'klingon' as unknown as 'zh', themePreset: 'default' });
    expect(err).toBeTruthy();
    expect(typeof err).toBe('string');
    // friendlyActionError renders Chinese; we don't pin to a specific
    // string, just assert non-empty.
    expect((err as string).length).toBeGreaterThan(0);
  });
});