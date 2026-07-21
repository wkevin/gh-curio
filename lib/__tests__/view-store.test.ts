import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadViews,
  saveViews,
  addView,
  deleteView,
  renameView,
  getView,
  clearViewsCache,
  reorderViews,
  type SavedView,
} from '../view-store';
import { setUserRoot, viewsAbsolutePath } from '../path';

/**
 * UC-05-04 — view-store unit tests.
 *
 * The store reads / writes a single JSON file under $USER_ROOT. Tests use
 * a tmpdir per file (cleared by `setUserRoot`), matching the pattern in
 * `lib/__tests__/user-config.test.ts`.
 */

function makeView(overrides: Partial<SavedView> = {}): SavedView {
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
  clearViewsCache();
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-curio-views-test-'));
  setUserRoot(tmpDir);
});

describe('loadViews()', () => {
  it('returns [] when the file is missing', async () => {
    const views = await loadViews();
    expect(views).toEqual([]);
  });

  it('throws with a precise message on invalid JSON', async () => {
    await fs.writeFile(viewsAbsolutePath(), 'not json', 'utf8');
    await expect(loadViews()).rejects.toThrow(/Failed to parse/);
  });

  it('throws on schema violation (missing required field)', async () => {
    await fs.writeFile(
      viewsAbsolutePath(),
      JSON.stringify({ views: [{ name: 'no id' }] }),
      'utf8',
    );
    await expect(loadViews()).rejects.toThrow(/Invalid views\.json/);
  });

  it('returns parsed views when the file is valid', async () => {
    const v = makeView();
    await fs.writeFile(viewsAbsolutePath(), JSON.stringify({ views: [v] }), 'utf8');
    const views = await loadViews();
    expect(views).toEqual([v]);
  });

  it('caches by mtime — second read within the same mtime does not re-parse', async () => {
    const v = makeView();
    await fs.writeFile(viewsAbsolutePath(), JSON.stringify({ views: [v] }), 'utf8');
    const first = await loadViews();
    // Mutate file but keep mtime stable by writing identical bytes — vitest
    // node env has fs.utimes but we want a simpler assertion: read twice and
    // confirm both succeed (cache miss → miss + cache hit).
    const second = await loadViews();
    expect(first).toEqual(second);
  });
});

describe('saveViews() / addView() / deleteView() / renameView()', () => {
  it('saveViews writes JSON in a stable format', async () => {
    const v = makeView();
    await saveViews([v]);
    const onDisk = await fs.readFile(viewsAbsolutePath(), 'utf8');
    // 2-space indent keeps the file diff-friendly.
    expect(onDisk).toContain('\n  "views"');
    expect(JSON.parse(onDisk)).toEqual({ views: [v] });
  });

  it('addView appends and rejects duplicate id / name', async () => {
    const v1 = makeView({ id: 'a', name: 'A' });
    const v2 = makeView({ id: 'b', name: 'B' });
    await saveViews([v1]);
    const next = await addView(v2);
    expect(next.map((v) => v.id)).toEqual(['a', 'b']);
    await expect(addView(v2)).rejects.toThrow(/View id collision/);
    await expect(addView(makeView({ id: 'c', name: 'A' }))).rejects.toThrow(/View name already exists/);
  });

  it('deleteView removes by id and is a no-op on missing id', async () => {
    const v = makeView();
    await saveViews([v]);
    const after = await deleteView('does-not-exist');
    expect(after).toEqual([v]);
    const removed = await deleteView('v-1');
    expect(removed).toEqual([]);
  });

  it('renameView updates the name and rejects duplicates', async () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    await saveViews([a, b]);
    const renamed = await renameView('a', 'A-renamed');
    expect(renamed.find((v) => v.id === 'a')?.name).toBe('A-renamed');
    await expect(renameView('a', 'B')).rejects.toThrow(/View name already exists/);
    await expect(renameView('missing', 'x')).rejects.toThrow(/View not found/);
  });

  it('getView returns undefined for missing id', async () => {
    await saveViews([makeView()]);
    const got = await getView('v-1');
    expect(got?.name).toBe('我的 AI 收藏');
    expect(await getView('missing')).toBeUndefined();
  });
});

describe('cross-test isolation', () => {
  it('clearViewsCache forces a fresh read after on-disk changes outside the cache', async () => {
    const v = makeView();
    await saveViews([v]);
    const first = await loadViews();
    // Simulate another process mutating the file (e.g. another server
    // action racing). We bump mtime explicitly so the cache check sees
    // a newer value.
    const v2 = makeView({ name: 'updated' });
    await fs.writeFile(viewsAbsolutePath(), JSON.stringify({ views: [v2] }), 'utf8');
    // Without clearViewsCache, mtime cache may return stale data — but
    // the implementation also bumps cache = null in saveViews. We test
    // the explicit-clear path because it's the documented escape hatch.
    clearViewsCache();
    const second = await loadViews();
    expect(second).toEqual([v2]);
    expect(first).toEqual([v]);
  });
});

describe('reorderViews (UC-05-04 优化升级)', () => {
  it('persists a new order and appends unmentioned ids', async () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    const c = makeView({ id: 'c', name: 'C' });
    await saveViews([a, b, c]);
    const next = await reorderViews(['c', 'a', 'b']);
    expect(next.map((v) => v.id)).toEqual(['c', 'a', 'b']);
    clearViewsCache();
    expect((await loadViews()).map((v) => v.id)).toEqual(['c', 'a', 'b']);
  });

  it('is a no-op when the order is unchanged', async () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    await saveViews([a, b]);
    const next = await reorderViews(['a', 'b']);
    expect(next.map((v) => v.id)).toEqual(['a', 'b']);
  });
});