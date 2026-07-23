// @vitest-environment jsdom
/**
 * IF-20-01 — local-collections unit tests.
 *
 * Mirrors `lib/__tests__/local-views.test.ts` structure (jsdom env, mocked
 * localStorage) so the parallel between view-storage and
 * collection-storage is obvious to future readers.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  addLocalCollection,
  deleteLocalCollection,
  exportLocalCollections,
  importLocalCollections,
  readLocalCollections,
  renameLocalCollection,
  reorderLocalCollections,
  setLocalCollectionRepos,
  writeLocalCollections,
  LOCAL_COLLECTIONS_KEY,
  type Collection,
} from '../local-repo-presets';
import { useLocalCollections } from '../use-local-repo-presets';

function makeCollection(over: Partial<Collection> = {}): Collection {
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

describe('readLocalCollections / writeLocalCollections', () => {
  it('writes then reads back identical array', () => {
    const list = [makeCollection(), makeCollection({ id: 'c2', name: 'Backend' })];
    writeLocalCollections(list);
    expect(readLocalCollections()).toEqual(list);
  });

  it('UC-17-01 — new writes go to the new key; reads read new key first', () => {
    writeLocalCollections([makeCollection()]);
    expect(localStorage.getItem('curio.repo-presets.local')).not.toBeNull();
  });

  it('UC-17-01 — legacy key readable for backward-compat (no data loss across rename)', () => {
    // Pre-rename: data lived under the legacy key.
    const legacy = [makeCollection({ id: 'old', name: 'Legacy' })];
    localStorage.setItem('curio.collections.local', JSON.stringify(legacy));
    // New reader should still find it.
    expect(readLocalCollections()).toEqual(legacy);
  });

  it('returns [] when storage key absent', () => {
    expect(readLocalCollections()).toEqual([]);
  });

  it('returns [] on corrupt JSON without throwing', () => {
    localStorage.setItem(LOCAL_COLLECTIONS_KEY, '{not-json');
    expect(() => readLocalCollections()).not.toThrow();
    expect(readLocalCollections()).toEqual([]);
  });

  it('returns [] on top-level shape mismatch', () => {
    localStorage.setItem(LOCAL_COLLECTIONS_KEY, JSON.stringify({ wrong: 'shape' }));
    expect(readLocalCollections()).toEqual([]);
  });

  it('drops malformed entries but keeps the valid ones', () => {
    const valid = makeCollection();
    localStorage.setItem(
      LOCAL_COLLECTIONS_KEY,
      JSON.stringify([valid, { id: 'bogus', name: 'no slugs' }]),
    );
    expect(readLocalCollections()).toEqual([valid]);
  });

  it('accepts the { collections: [...] } envelope', () => {
    const list = [makeCollection()];
    localStorage.setItem(
      LOCAL_COLLECTIONS_KEY,
      JSON.stringify({ collections: list }),
    );
    expect(readLocalCollections()).toEqual(list);
  });
});

describe('addLocalCollection', () => {
  it('appends a new collection when id + name are unique', () => {
    const cur: Collection[] = [];
    const next = addLocalCollection(cur, makeCollection({ id: 'a', name: 'A' }));
    expect(next.map((c) => c.id)).toEqual(['a']);
  });

  it('throws on id collision', () => {
    const cur = [makeCollection({ id: 'a', name: 'A' })];
    expect(() =>
      addLocalCollection(cur, makeCollection({ id: 'a', name: 'B' })),
    ).toThrow(/id collision/i);
  });

  it('throws on name collision', () => {
    const cur = [makeCollection({ id: 'a', name: 'A' })];
    expect(() =>
      addLocalCollection(cur, makeCollection({ id: 'b', name: 'A' })),
    ).toThrow(/name already exists/i);
  });
});

describe('deleteLocalCollection', () => {
  it('removes the matching id and keeps others', () => {
    const cur = [makeCollection({ id: 'a' }), makeCollection({ id: 'b', name: 'B' })];
    expect(deleteLocalCollection(cur, 'a').map((c) => c.id)).toEqual(['b']);
  });
});

describe('renameLocalCollection', () => {
  it('updates only the targeted id', () => {
    const cur = [
      makeCollection({ id: 'a', name: 'A' }),
      makeCollection({ id: 'b', name: 'B' }),
    ];
    const out = renameLocalCollection(cur, 'a', 'A2');
    expect(out.map((c) => c.name)).toEqual(['A2', 'B']);
  });

  it('throws when id not found', () => {
    expect(() => renameLocalCollection([], 'missing', 'X')).toThrow(/not found/i);
  });

  it('throws when name collides with another collection', () => {
    const cur = [
      makeCollection({ id: 'a', name: 'A' }),
      makeCollection({ id: 'b', name: 'B' }),
    ];
    expect(() => renameLocalCollection(cur, 'a', 'B')).toThrow(/name already exists/i);
  });
});

describe('setLocalCollectionRepos', () => {
  it('dedupes + preserves order', () => {
    const cur = [makeCollection({ repoSlugs: ['a', 'b'] })];
    const out = setLocalCollectionRepos(cur, 'c1', ['c', 'a', 'd', 'a']);
    expect(out[0].repoSlugs).toEqual(['c', 'a', 'd']);
  });

  it('throws when id not found', () => {
    expect(() =>
      setLocalCollectionRepos([], 'missing', ['a']),
    ).toThrow(/not found/i);
  });
});

describe('reorderLocalCollections', () => {
  it('reorders to match orderedIds and appends remainder', () => {
    const cur = [
      makeCollection({ id: 'a', name: 'A' }),
      makeCollection({ id: 'b', name: 'B' }),
      makeCollection({ id: 'c', name: 'C' }),
    ];
    const out = reorderLocalCollections(cur, ['c', 'a']);
    expect(out.map((c) => c.id)).toEqual(['c', 'a', 'b']);
  });

  it('ignores unknown ids in orderedIds', () => {
    const cur = [
      makeCollection({ id: 'a', name: 'A' }),
      makeCollection({ id: 'b', name: 'B' }),
    ];
    const out = reorderLocalCollections(cur, ['b', 'unknown']);
    expect(out.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('exportLocalCollections / importLocalCollections', () => {
  it('round-trips via export-then-import', () => {
    const list = [makeCollection(), makeCollection({ id: 'c2', name: 'C2' })];
    writeLocalCollections(list);
    const json = exportLocalCollections();
    // Reset storage so import must rebuild from scratch.
    localStorage.clear();
    expect(readLocalCollections()).toEqual([]);
    const result = importLocalCollections(json);
    expect(result.added).toBe(2);
    expect(result.skipped).toBe(0);
    expect(readLocalCollections()).toEqual(list);
  });

  it('skips id collisions on import', () => {
    writeLocalCollections([makeCollection({ id: 'a', name: 'A' })]);
    const result = importLocalCollections(
      JSON.stringify({
        collections: [
          makeCollection({ id: 'a', name: 'Conflict' }),
          makeCollection({ id: 'b', name: 'B' }),
        ],
      }),
    );
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('throws on unparseable JSON', () => {
    expect(() => importLocalCollections('not-json')).toThrow(/JSON/);
  });

  it('throws on wrong top-level shape', () => {
    expect(() =>
      importLocalCollections(JSON.stringify({ wrong: 'shape' })),
    ).toThrow(/格式/);
  });
});

describe('storage unavailability', () => {
  it('read returns [] when window is undefined (SSR)', () => {
    // Simulate SSR by removing window for the duration of one call.
    const originalWindow = globalThis.window;
    (delete (globalThis as { window?: unknown }).window);
    try {
      expect(readLocalCollections()).toEqual([]);
    } finally {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });
});
