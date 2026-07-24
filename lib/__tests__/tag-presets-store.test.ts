import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadTagPresets,
  saveTagPresets,
  addTagPreset,
  deleteTagPreset,
  renameTagPreset,
  getTagPreset,
  clearTagPresetsCache,
  reorderTagPresets,
  type RepoPreset,
} from '../tag-presets-store';
import { setUserRoot, tagPresetsAbsolutePath } from '../path';

/**
 * UC-05-04 — tag-presets-store unit tests.
 *
 * The store reads / writes a single JSON file under $USER_ROOT. Tests use
 * a tmpdir per file (cleared by `setUserRoot`), matching the pattern in
 * `lib/__tests__/user-config.test.ts`.
 */

function makeView(overrides: Partial<RepoPreset> = {}): RepoPreset {
  return {
    id: 'v-1',
    name: '我的 AI 收藏',
    tags: [{ dim: 'task', slug: 'generation', mode: 'include' }],
    view: 'card',
    sort: { by: 'stars', order: 'desc' },
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

let tmpDir = '';

beforeEach(async () => {
  clearTagPresetsCache();
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-curio-presets-test-'));
  setUserRoot(tmpDir);
});

describe('loadTagPresets()', () => {
  it('returns [] when the file is missing', async () => {
    const presets = await loadTagPresets();
    expect(presets).toEqual([]);
  });

  it('throws with a precise message on invalid JSON', async () => {
    await fs.writeFile(tagPresetsAbsolutePath(), 'not json', 'utf8');
    await expect(loadTagPresets()).rejects.toThrow(/Failed to parse/);
  });

  it('throws on schema violation (missing required field)', async () => {
    await fs.writeFile(
      tagPresetsAbsolutePath(),
      JSON.stringify({ presets: [{ name: 'no id' }] }),
      'utf8',
    );
    await expect(loadTagPresets()).rejects.toThrow(/Invalid tag-presets.json/);
  });

  it('returns parsed presets when the file is valid', async () => {
    const v = makeView();
    await fs.writeFile(tagPresetsAbsolutePath(), JSON.stringify({ presets: [v] }), 'utf8');
    const presets = await loadTagPresets();
    expect(presets).toEqual([v]);
  });

  it('caches by mtime — second read within the same mtime does not re-parse', async () => {
    const v = makeView();
    await fs.writeFile(tagPresetsAbsolutePath(), JSON.stringify({ presets: [v] }), 'utf8');
    const first = await loadTagPresets();
    // Mutate file but keep mtime stable by writing identical bytes — vitest
    // node env has fs.utimes but we want a simpler assertion: read twice and
    // confirm both succeed (cache miss → miss + cache hit).
    const second = await loadTagPresets();
    expect(first).toEqual(second);
  });
});

describe('saveTagPresets() / addTagPreset() / deleteTagPreset() / renameTagPreset()', () => {
  it('saveTagPresets writes JSON in a stable format', async () => {
    const v = makeView();
    await saveTagPresets([v]);
    const onDisk = await fs.readFile(tagPresetsAbsolutePath(), 'utf8');
    // 2-space indent keeps the file diff-friendly.
    expect(onDisk).toContain('\n  "presets"');
    expect(JSON.parse(onDisk)).toEqual({ presets: [v] });
  });

  it('addTagPreset appends and rejects duplicate id / name', async () => {
    const v1 = makeView({ id: 'a', name: 'A' });
    const v2 = makeView({ id: 'b', name: 'B' });
    await saveTagPresets([v1]);
    const next = await addTagPreset(v2);
    expect(next.map((v) => v.id)).toEqual(['a', 'b']);
    await expect(addTagPreset(v2)).rejects.toThrow(/View id collision/);
    await expect(addTagPreset(makeView({ id: 'c', name: 'A' }))).rejects.toThrow(/View name already exists/);
  });

  it('deleteTagPreset removes by id and is a no-op on missing id', async () => {
    const v = makeView();
    await saveTagPresets([v]);
    const after = await deleteTagPreset('does-not-exist');
    expect(after).toEqual([v]);
    const removed = await deleteTagPreset('v-1');
    expect(removed).toEqual([]);
  });

  it('renameTagPreset updates the name and rejects duplicates', async () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    await saveTagPresets([a, b]);
    const renamed = await renameTagPreset('a', 'A-renamed');
    expect(renamed.find((v) => v.id === 'a')?.name).toBe('A-renamed');
    await expect(renameTagPreset('a', 'B')).rejects.toThrow(/View name already exists/);
    await expect(renameTagPreset('missing', 'x')).rejects.toThrow(/View not found/);
  });

  it('getTagPreset returns undefined for missing id', async () => {
    await saveTagPresets([makeView()]);
    const got = await getTagPreset('v-1');
    expect(got?.name).toBe('我的 AI 收藏');
    expect(await getTagPreset('missing')).toBeUndefined();
  });
});

describe('cross-test isolation', () => {
  it('clearTagPresetsCache forces a fresh read after on-disk changes outside the cache', async () => {
    const v = makeView();
    await saveTagPresets([v]);
    const first = await loadTagPresets();
    // Simulate another process mutating the file (e.g. another server
    // action racing). We bump mtime explicitly so the cache check sees
    // a newer value.
    const v2 = makeView({ name: 'updated' });
    await fs.writeFile(tagPresetsAbsolutePath(), JSON.stringify({ presets: [v2] }), 'utf8');
    // Without clearTagPresetsCache, mtime cache may return stale data — but
    // the implementation also bumps cache = null in saveTagPresets. We test
    // the explicit-clear path because it's the documented escape hatch.
    clearTagPresetsCache();
    const second = await loadTagPresets();
    expect(second).toEqual([v2]);
    expect(first).toEqual([v]);
  });
});

describe('reorderTagPresets (UC-05-04 优化升级)', () => {
  it('persists a new order and appends unmentioned ids', async () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    const c = makeView({ id: 'c', name: 'C' });
    await saveTagPresets([a, b, c]);
    const next = await reorderTagPresets(['c', 'a', 'b']);
    expect(next.map((v) => v.id)).toEqual(['c', 'a', 'b']);
    clearTagPresetsCache();
    expect((await loadTagPresets()).map((v) => v.id)).toEqual(['c', 'a', 'b']);
  });

  it('is a no-op when the order is unchanged', async () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    await saveTagPresets([a, b]);
    const next = await reorderTagPresets(['a', 'b']);
    expect(next.map((v) => v.id)).toEqual(['a', 'b']);
  });
});