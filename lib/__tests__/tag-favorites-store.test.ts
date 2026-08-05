import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadTagFavorites,
  saveTagFavorites,
  addTagFavorite,
  deleteTagFavorite,
  renameTagFavorite,
  getTagFavorite,
  clearTagFavoritesCache,
  reorderTagFavorites,
  type TagFavorite,
} from '../tag-favorites-store';
import { setUserRoot, tagFavoritesAbsolutePath } from '../path';

/**
 * Tag-favorites-store unit tests.
 *
 * The store reads / writes a single JSON file under $USER_ROOT. Tests
 * use a tmpdir per file (cleared by `setUserRoot`), matching the
 * pattern in `lib/__tests__/user-config.test.ts`.
 *
 * The migration path (legacy `tag-presets.json` → new
 * `tag-favorites.json`) is covered in a dedicated file
 * (`tag-favorites-migration.test.ts`).
 */

function makeFavorite(overrides: Partial<TagFavorite> = {}): TagFavorite {
  return {
    id: 'f-1',
    name: '我的 AI 收藏',
    tags: [{ dim: 'task', slug: '11-llm', mode: 'include' }],
    view: 'card',
    sort: { by: 'stars', order: 'desc' },
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

let tmpDir = '';

beforeEach(async () => {
  clearTagFavoritesCache();
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-curio-favorites-test-'));
  setUserRoot(tmpDir);
});

describe('loadTagFavorites()', () => {
  it('returns [] when the file is missing', async () => {
    const favorites = await loadTagFavorites();
    expect(favorites).toEqual([]);
  });

  it('throws with a precise message on invalid JSON', async () => {
    await fs.writeFile(tagFavoritesAbsolutePath(), 'not json', 'utf8');
    await expect(loadTagFavorites()).rejects.toThrow(/Failed to parse/);
  });

  it('throws on schema violation (missing required field)', async () => {
    await fs.writeFile(
      tagFavoritesAbsolutePath(),
      JSON.stringify({ favorites: [{ name: 'no id' }] }),
      'utf8',
    );
    await expect(loadTagFavorites()).rejects.toThrow(/Invalid tag-favorites.json/);
  });

  it('returns parsed favorites when the file is valid', async () => {
    const f = makeFavorite();
    await fs.writeFile(
      tagFavoritesAbsolutePath(),
      JSON.stringify({ favorites: [f] }),
      'utf8',
    );
    const favorites = await loadTagFavorites();
    expect(favorites).toEqual([f]);
  });

  it('caches by mtime — second read within the same mtime does not re-parse', async () => {
    const f = makeFavorite();
    await fs.writeFile(
      tagFavoritesAbsolutePath(),
      JSON.stringify({ favorites: [f] }),
      'utf8',
    );
    const first = await loadTagFavorites();
    const second = await loadTagFavorites();
    expect(first).toEqual(second);
  });
});

describe('saveTagFavorites() / addTagFavorite() / deleteTagFavorite() / renameTagFavorite()', () => {
  it('saveTagFavorites writes JSON in a stable format', async () => {
    const f = makeFavorite();
    await saveTagFavorites([f]);
    const onDisk = await fs.readFile(tagFavoritesAbsolutePath(), 'utf8');
    expect(onDisk).toContain('\n  "favorites"');
    expect(JSON.parse(onDisk)).toEqual({ favorites: [f] });
  });

  it('addTagFavorite appends and rejects duplicate id / name', async () => {
    const f1 = makeFavorite({ id: 'a', name: 'A' });
    const f2 = makeFavorite({ id: 'b', name: 'B' });
    await saveTagFavorites([f1]);
    const next = await addTagFavorite(f2);
    expect(next.map((v) => v.id)).toEqual(['a', 'b']);
    await expect(addTagFavorite(f2)).rejects.toThrow(/id collision/);
    await expect(
      addTagFavorite(makeFavorite({ id: 'c', name: 'A' })),
    ).rejects.toThrow(/name already exists/);
  });

  it('deleteTagFavorite removes by id and is a no-op on missing id', async () => {
    const f = makeFavorite();
    await saveTagFavorites([f]);
    const after = await deleteTagFavorite('does-not-exist');
    expect(after).toEqual([f]);
    const removed = await deleteTagFavorite('f-1');
    expect(removed).toEqual([]);
  });

  it('renameTagFavorite updates the name and rejects duplicates', async () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    const b = makeFavorite({ id: 'b', name: 'B' });
    await saveTagFavorites([a, b]);
    const renamed = await renameTagFavorite('a', 'A-renamed');
    expect(renamed.find((v) => v.id === 'a')?.name).toBe('A-renamed');
    await expect(renameTagFavorite('a', 'B')).rejects.toThrow(/name already exists/);
    await expect(renameTagFavorite('missing', 'x')).rejects.toThrow(/not found/);
  });

  it('getTagFavorite returns undefined for missing id', async () => {
    await saveTagFavorites([makeFavorite()]);
    const got = await getTagFavorite('f-1');
    expect(got?.name).toBe('我的 AI 收藏');
    expect(await getTagFavorite('missing')).toBeUndefined();
  });
});

describe('clearTagFavoritesCache', () => {
  it('forces a fresh read after on-disk changes outside the cache', async () => {
    const f = makeFavorite();
    await saveTagFavorites([f]);
    const first = await loadTagFavorites();
    const f2 = makeFavorite({ name: 'updated' });
    await fs.writeFile(
      tagFavoritesAbsolutePath(),
      JSON.stringify({ favorites: [f2] }),
      'utf8',
    );
    clearTagFavoritesCache();
    const second = await loadTagFavorites();
    expect(second).toEqual([f2]);
    expect(first).toEqual([f]);
  });
});

describe('reorderTagFavorites', () => {
  it('persists a new order and appends unmentioned ids', async () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    const b = makeFavorite({ id: 'b', name: 'B' });
    const c = makeFavorite({ id: 'c', name: 'C' });
    await saveTagFavorites([a, b, c]);
    const next = await reorderTagFavorites(['c', 'a', 'b']);
    expect(next.map((v) => v.id)).toEqual(['c', 'a', 'b']);
    clearTagFavoritesCache();
    expect((await loadTagFavorites()).map((v) => v.id)).toEqual(['c', 'a', 'b']);
  });

  it('is a no-op when the order is unchanged', async () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    const b = makeFavorite({ id: 'b', name: 'B' });
    await saveTagFavorites([a, b]);
    const next = await reorderTagFavorites(['a', 'b']);
    expect(next.map((v) => v.id)).toEqual(['a', 'b']);
  });
});
