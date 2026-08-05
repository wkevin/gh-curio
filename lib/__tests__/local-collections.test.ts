// @vitest-environment jsdom
/**
 * IF-20-01 — local-collections unit tests.
 *
 * Mirrors `lib/__tests__/local-tag-favorites.test.ts` structure (jsdom env,
 * mocked localStorage) so the parallel between favorite-storage and
 * collection-storage is obvious to future readers.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  addLocalRepoPreset,
  deleteLocalRepoPreset,
  exportLocalRepoPresets,
  importLocalRepoPresets,
  readLocalRepoPresets,
  renameLocalRepoPreset,
  reorderLocalRepoPresets,
  setLocalRepoPresetRepos,
  writeLocalRepoPresets,
  LEGACY_LOCAL_TAG_PRESETS_KEY,
  type RepoPreset,
} from '../local-repo-presets';
import { useLocalRepoPresets } from '../use-local-repo-presets';

function makeRepoPreset(over: Partial<RepoPreset> = {}): RepoPreset {
  return {
    id: 'c1',
    name: 'Front-end favorites',
    repoSlugs: ['facebook/react', 'vercel/next.js'],
    createdAt: 1_700_000_000_000,
    ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('readLocalRepoPresets / writeLocalRepoPresets', () => {
  it('writes then reads back identical array', () => {
    const list = [makeRepoPreset(), makeRepoPreset({ id: 'c2', name: 'Backend' })];
    writeLocalRepoPresets(list);
    expect(readLocalRepoPresets()).toEqual(list);
  });

  it('UC-17-01 — new writes go to the new key; reads read new key first', () => {
    writeLocalRepoPresets([makeRepoPreset()]);
    expect(localStorage.getItem('curio.repo-presets.local')).not.toBeNull();
  });

  it('UC-17-01 — legacy key readable for backward-compat (no data loss across rename)', () => {
    // Pre-rename: data lived under the legacy key.
    const legacy = [makeRepoPreset({ id: 'old', name: 'Legacy' })];
    localStorage.setItem('curio.collections.local', JSON.stringify(legacy));
    // New reader should still find it.
    expect(readLocalRepoPresets()).toEqual(legacy);
  });

  it('returns [] when storage key absent', () => {
    expect(readLocalRepoPresets()).toEqual([]);
  });

  it('returns [] on corrupt JSON without throwing', () => {
    localStorage.setItem(LEGACY_LOCAL_TAG_PRESETS_KEY, '{not-json');
    expect(() => readLocalRepoPresets()).not.toThrow();
    expect(readLocalRepoPresets()).toEqual([]);
  });

  it('returns [] on top-level shape mismatch', () => {
    localStorage.setItem(LEGACY_LOCAL_TAG_PRESETS_KEY, JSON.stringify({ wrong: 'shape' }));
    expect(readLocalRepoPresets()).toEqual([]);
  });

  it('drops malformed entries but keeps the valid ones', () => {
    const valid = makeRepoPreset();
    localStorage.setItem(
      LEGACY_LOCAL_TAG_PRESETS_KEY,
      JSON.stringify([valid, { id: 'bogus', name: 'no slugs' }]),
    );
    expect(readLocalRepoPresets()).toEqual([valid]);
  });

  it('accepts the { collections: [...] } envelope', () => {
    const list = [makeRepoPreset()];
    localStorage.setItem(
      LEGACY_LOCAL_TAG_PRESETS_KEY,
      JSON.stringify({ collections: list }),
    );
    expect(readLocalRepoPresets()).toEqual(list);
  });
});

describe('addLocalRepoPreset', () => {
  it('appends a new collection when id + name are unique', () => {
    const cur: RepoPreset[] = [];
    const next = addLocalRepoPreset(cur, makeRepoPreset({ id: 'a', name: 'A' }));
    expect(next.map((c) => c.id)).toEqual(['a']);
  });

  it('throws on id collision', () => {
    const cur = [makeRepoPreset({ id: 'a', name: 'A' })];
    expect(() =>
      addLocalRepoPreset(cur, makeRepoPreset({ id: 'a', name: 'B' })),
    ).toThrow(/id collision/i);
  });

  it('throws on name collision', () => {
    const cur = [makeRepoPreset({ id: 'a', name: 'A' })];
    expect(() =>
      addLocalRepoPreset(cur, makeRepoPreset({ id: 'b', name: 'A' })),
    ).toThrow(/name already exists/i);
  });
});

describe('deleteLocalRepoPreset', () => {
  it('removes the matching id and keeps others', () => {
    const cur = [makeRepoPreset({ id: 'a' }), makeRepoPreset({ id: 'b', name: 'B' })];
    expect(deleteLocalRepoPreset(cur, 'a').map((c) => c.id)).toEqual(['b']);
  });
});

describe('renameLocalRepoPreset', () => {
  it('updates only the targeted id', () => {
    const cur = [
      makeRepoPreset({ id: 'a', name: 'A' }),
      makeRepoPreset({ id: 'b', name: 'B' }),
    ];
    const out = renameLocalRepoPreset(cur, 'a', 'A2');
    expect(out.map((c) => c.name)).toEqual(['A2', 'B']);
  });

  it('throws when id not found', () => {
    expect(() => renameLocalRepoPreset([], 'missing', 'X')).toThrow(/not found/i);
  });

  it('throws when name collides with another collection', () => {
    const cur = [
      makeRepoPreset({ id: 'a', name: 'A' }),
      makeRepoPreset({ id: 'b', name: 'B' }),
    ];
    expect(() => renameLocalRepoPreset(cur, 'a', 'B')).toThrow(/name already exists/i);
  });
});

describe('setLocalRepoPresetRepos', () => {
  it('dedupes + preserves order', () => {
    const cur = [makeRepoPreset({ repoSlugs: ['a', 'b'] })];
    const out = setLocalRepoPresetRepos(cur, 'c1', ['c', 'a', 'd', 'a']);
    expect(out[0].repoSlugs).toEqual(['c', 'a', 'd']);
  });

  it('throws when id not found', () => {
    expect(() =>
      setLocalRepoPresetRepos([], 'missing', ['a']),
    ).toThrow(/not found/i);
  });
});

describe('reorderLocalRepoPresets', () => {
  it('reorders to match orderedIds and appends remainder', () => {
    const cur = [
      makeRepoPreset({ id: 'a', name: 'A' }),
      makeRepoPreset({ id: 'b', name: 'B' }),
      makeRepoPreset({ id: 'c', name: 'C' }),
    ];
    const out = reorderLocalRepoPresets(cur, ['c', 'a']);
    expect(out.map((c) => c.id)).toEqual(['c', 'a', 'b']);
  });

  it('ignores unknown ids in orderedIds', () => {
    const cur = [
      makeRepoPreset({ id: 'a', name: 'A' }),
      makeRepoPreset({ id: 'b', name: 'B' }),
    ];
    const out = reorderLocalRepoPresets(cur, ['b', 'unknown']);
    expect(out.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('exportLocalRepoPresets / importLocalRepoPresets', () => {
  it('round-trips via export-then-import', () => {
    const list = [makeRepoPreset(), makeRepoPreset({ id: 'c2', name: 'C2' })];
    writeLocalRepoPresets(list);
    const json = exportLocalRepoPresets();
    // Reset storage so import must rebuild from scratch.
    localStorage.clear();
    expect(readLocalRepoPresets()).toEqual([]);
    const result = importLocalRepoPresets(json);
    expect(result.added).toBe(2);
    expect(result.skipped).toBe(0);
    expect(readLocalRepoPresets()).toEqual(list);
  });

  it('skips id collisions on import', () => {
    writeLocalRepoPresets([makeRepoPreset({ id: 'a', name: 'A' })]);
    const result = importLocalRepoPresets(
      JSON.stringify({
        collections: [
          makeRepoPreset({ id: 'a', name: 'Conflict' }),
          makeRepoPreset({ id: 'b', name: 'B' }),
        ],
      }),
    );
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('throws on unparseable JSON', () => {
    expect(() => importLocalRepoPresets('not-json')).toThrow(/JSON/);
  });

  it('throws on wrong top-level shape', () => {
    expect(() =>
      importLocalRepoPresets(JSON.stringify({ wrong: 'shape' })),
    ).toThrow(/格式/);
  });
});

describe('storage unavailability', () => {
  it('read returns [] when window is undefined (SSR)', () => {
    // Simulate SSR by removing window for the duration of one call.
    const originalWindow = globalThis.window;
    (delete (globalThis as { window?: unknown }).window);
    try {
      expect(readLocalRepoPresets()).toEqual([]);
    } finally {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });
});
