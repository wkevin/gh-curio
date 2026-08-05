import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadTagFavorites, clearTagFavoritesCache } from '../tag-favorites-store';
import { setUserRoot, tagFavoritesAbsolutePath, tagPresetsAbsolutePath } from '../path';

/**
 * Tests the one-time migration of the legacy on-disk file
 * `tag-presets.json` (the previous version's name) into the new
 * `tag-favorites.json`.
 *
 * The migration contract is:
 *   1. `loadTagFavorites()` notices the absence of the new file +
 *      presence of the old file
 *   2. Reads the old content via the legacy `presets` envelope schema
 *   3. Writes it to the new path under the `favorites` envelope
 *   4. Deletes the old file
 *   5. Returns the migrated list (and updates the mtime cache)
 *
 * If the old file is corrupt, the migration throws (so the user can
 * fix it manually) — covering that path too.
 */

const LEGACY_PRESETS_FILE = () => tagPresetsAbsolutePath();
const NEW_FAVORITES_FILE = () => tagFavoritesAbsolutePath();

beforeEach(async () => {
  clearTagFavoritesCache();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-curio-migration-test-'));
  setUserRoot(tmpDir);
});

describe('loadTagFavorites() one-time migration', () => {
  it('moves a legacy tag-presets.json to tag-favorites.json on first read', async () => {
    const legacy = {
      presets: [
        {
          id: 'v-1',
          name: '我的视图',
          tags: [{ dim: 'task', slug: '11-llm', mode: 'include' }],
          view: 'card',
          sort: { by: 'stars', order: 'desc' },
          createdAt: 1_700_000_000_000,
        },
      ],
    };
    await fs.writeFile(LEGACY_PRESETS_FILE(), JSON.stringify(legacy), 'utf8');

    // Both files visible BEFORE the read.
    await expect(fs.stat(LEGACY_PRESETS_FILE())).resolves.toBeDefined();
    await expect(fs.stat(NEW_FAVORITES_FILE())).rejects.toThrow(/ENOENT/);

    const favorites = await loadTagFavorites();

    // Migration happened.
    expect(favorites).toHaveLength(1);
    expect(favorites[0].id).toBe('v-1');
    expect(favorites[0].name).toBe('我的视图');
    await expect(fs.stat(NEW_FAVORITES_FILE())).resolves.toBeDefined();
    // Old file deleted.
    await expect(fs.stat(LEGACY_PRESETS_FILE())).rejects.toThrow(/ENOENT/);

    // New file has the new envelope.
    const onDisk = JSON.parse(await fs.readFile(NEW_FAVORITES_FILE(), 'utf8'));
    expect(onDisk).toHaveProperty('favorites');
    expect(onDisk.favorites[0].id).toBe('v-1');
  });

  it('throws (does NOT migrate) when the legacy file is unparseable JSON', async () => {
    await fs.writeFile(LEGACY_PRESETS_FILE(), '{not json', 'utf8');
    await expect(loadTagFavorites()).rejects.toThrow(/Failed to parse legacy/);
    // Old file preserved so user can fix it.
    await expect(fs.stat(LEGACY_PRESETS_FILE())).resolves.toBeDefined();
    // New file never created.
    await expect(fs.stat(NEW_FAVORITES_FILE())).rejects.toThrow(/ENOENT/);
  });

  it('throws (does NOT migrate) when the legacy file violates schema', async () => {
    await fs.writeFile(
      LEGACY_PRESETS_FILE(),
      JSON.stringify({ presets: [{ name: 'no id' }] }),
      'utf8',
    );
    await expect(loadTagFavorites()).rejects.toThrow(/Invalid legacy/);
    await expect(fs.stat(LEGACY_PRESETS_FILE())).resolves.toBeDefined();
    await expect(fs.stat(NEW_FAVORITES_FILE())).rejects.toThrow(/ENOENT/);
  });

  it('returns [] when neither file exists (no migration needed)', async () => {
    expect(await loadTagFavorites()).toEqual([]);
  });

  it('reads from new file when both exist (new file wins; no re-migration)', async () => {
    const legacy = {
      presets: [
        {
          id: 'old',
          name: 'OLD',
          tags: [],
          view: 'card',
          sort: { by: 'fetchedAt', order: 'desc' },
          createdAt: 1,
        },
      ],
    };
    const newer = {
      favorites: [
        {
          id: 'new',
          name: 'NEW',
          tags: [],
          view: 'card',
          sort: { by: 'fetchedAt', order: 'desc' },
          createdAt: 2,
        },
      ],
    };
    await fs.writeFile(LEGACY_PRESETS_FILE(), JSON.stringify(legacy), 'utf8');
    await fs.writeFile(NEW_FAVORITES_FILE(), JSON.stringify(newer), 'utf8');

    const favorites = await loadTagFavorites();
    expect(favorites).toHaveLength(1);
    expect(favorites[0].id).toBe('new');
    // Old file untouched (we only delete when new is missing).
    await expect(fs.stat(LEGACY_PRESETS_FILE())).resolves.toBeDefined();
  });

  it('migration is idempotent — second call after migration returns the same list', async () => {
    const legacy = {
      presets: [
        {
          id: 'v-1',
          name: '我的视图',
          tags: [],
          view: 'card',
          sort: { by: 'fetchedAt', order: 'desc' },
          createdAt: 1,
        },
      ],
    };
    await fs.writeFile(LEGACY_PRESETS_FILE(), JSON.stringify(legacy), 'utf8');

    const first = await loadTagFavorites();
    const second = await loadTagFavorites();
    expect(first).toEqual(second);
    expect(first[0].id).toBe('v-1');
  });
});
