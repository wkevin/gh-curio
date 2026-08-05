// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  LOCAL_TAG_FAVORITES_KEY,
  LEGACY_TAG_PRESETS_KEY,
  LEGACY_VIEWS_KEY,
  READ_KEYS,
  readLocalTagFavorites,
  writeLocalTagFavorites,
  addLocalTagFavorite,
  deleteLocalTagFavorite,
  renameLocalTagFavorite,
  exportLocalTagFavorites,
  importLocalTagFavorites,
  reorderLocalTagFavorites,
} from '../local-tag-favorites';
import { useLocalTagFavorites } from '../use-local-tag-favorites';
import type { TagFavorite } from '../tag-favorites-schema';

/**
 * Local-tag-favorites unit tests.
 *
 * jsdom gives us a real `window.localStorage`. Covers happy-path CRUD,
 * the new key-priority chain (current → legacy-presets → legacy-views),
 * corruption tolerance, the envelope form, the legacy / current
 * envelope compatibility on import, and the hydration-safe hook.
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

beforeEach(() => {
  window.localStorage.clear();
});

describe('READ_KEYS priority chain', () => {
  it('lists the new key first, then legacy keys', () => {
    expect(READ_KEYS).toEqual([
      LOCAL_TAG_FAVORITES_KEY,
      LEGACY_TAG_PRESETS_KEY,
      LEGACY_VIEWS_KEY,
    ]);
    expect(LOCAL_TAG_FAVORITES_KEY).toBe('curio.tag-favorites.local');
    expect(LEGACY_TAG_PRESETS_KEY).toBe('curio.tag-presets.local');
    expect(LEGACY_VIEWS_KEY).toBe('curio.views.local');
  });
});

describe('readLocalTagFavorites / writeLocalTagFavorites', () => {
  it('round-trips a favorite through storage', () => {
    const f = makeFavorite();
    expect(writeLocalTagFavorites([f])).toBe(true);
    expect(readLocalTagFavorites()).toEqual([f]);
  });

  it('returns [] when no key is set', () => {
    expect(readLocalTagFavorites()).toEqual([]);
  });

  it('reads from the legacy presets key when new key is empty', () => {
    const f = makeFavorite();
    window.localStorage.setItem(
      LEGACY_TAG_PRESETS_KEY,
      JSON.stringify([f]),
    );
    expect(readLocalTagFavorites()).toEqual([f]);
  });

  it('reads from the legacy views key when both new + presets are empty', () => {
    const f = makeFavorite();
    window.localStorage.setItem(LEGACY_VIEWS_KEY, JSON.stringify([f]));
    expect(readLocalTagFavorites()).toEqual([f]);
  });

  it('prefers the new key over legacy keys', () => {
    const newF = makeFavorite({ id: 'new', name: 'new' });
    const legacyF = makeFavorite({ id: 'legacy', name: 'legacy' });
    window.localStorage.setItem(LOCAL_TAG_FAVORITES_KEY, JSON.stringify([newF]));
    window.localStorage.setItem(LEGACY_TAG_PRESETS_KEY, JSON.stringify([legacyF]));
    expect(readLocalTagFavorites()).toEqual([newF]);
  });

  it('writes only to the new key, never to legacy keys', () => {
    const f = makeFavorite();
    writeLocalTagFavorites([f]);
    expect(window.localStorage.getItem(LOCAL_TAG_FAVORITES_KEY)).not.toBeNull();
    expect(window.localStorage.getItem(LEGACY_TAG_PRESETS_KEY)).toBeNull();
    expect(window.localStorage.getItem(LEGACY_VIEWS_KEY)).toBeNull();
  });

  it('returns [] on unparseable JSON (corruption), does not throw', () => {
    window.localStorage.setItem(LOCAL_TAG_FAVORITES_KEY, '{not json');
    expect(() => readLocalTagFavorites()).not.toThrow();
    expect(readLocalTagFavorites()).toEqual([]);
  });

  it('skips schema-invalid entries but keeps valid ones', () => {
    const good = makeFavorite({ id: 'good', name: 'good' });
    window.localStorage.setItem(
      LOCAL_TAG_FAVORITES_KEY,
      JSON.stringify([good, { id: '', name: 'bad' }, { garbage: true }]),
    );
    expect(readLocalTagFavorites()).toEqual([good]);
  });

  it('accepts the { favorites: [...] } envelope form', () => {
    const f = makeFavorite();
    window.localStorage.setItem(
      LOCAL_TAG_FAVORITES_KEY,
      JSON.stringify({ favorites: [f] }),
    );
    expect(readLocalTagFavorites()).toEqual([f]);
  });

  it('migrates legacy `only` mode to `include` on read', () => {
    const legacy = {
      ...makeFavorite(),
      tags: [{ dim: 'task', slug: '11-llm', mode: 'only' }],
    };
    window.localStorage.setItem(LOCAL_TAG_FAVORITES_KEY, JSON.stringify([legacy]));
    expect(readLocalTagFavorites()[0].tags[0].mode).toBe('include');
  });
});

describe('pure mutators', () => {
  it('addLocalTagFavorite rejects id + name collisions', () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    expect(addLocalTagFavorite([], a)).toEqual([a]);
    expect(() => addLocalTagFavorite([a], makeFavorite({ id: 'a', name: 'B' }))).toThrow(
      /collision/,
    );
    expect(() => addLocalTagFavorite([a], makeFavorite({ id: 'b', name: 'A' }))).toThrow(
      /already exists/,
    );
  });

  it('deleteLocalTagFavorite is a no-op for a missing id', () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    expect(deleteLocalTagFavorite([a], 'nope')).toEqual([a]);
    expect(deleteLocalTagFavorite([a], 'a')).toEqual([]);
  });

  it('renameLocalTagFavorite throws on missing id and on duplicate name', () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    const b = makeFavorite({ id: 'b', name: 'B' });
    expect(() => renameLocalTagFavorite([a], 'nope', 'X')).toThrow(/not found/);
    expect(() => renameLocalTagFavorite([a, b], 'a', 'B')).toThrow(/already exists/);
    expect(renameLocalTagFavorite([a, b], 'a', 'A2')[0].name).toBe('A2');
    expect(renameLocalTagFavorite([a], 'a', 'A')[0].name).toBe('A');
  });

  it('reorderLocalTagFavorites reorders by id and appends unmentioned ids', () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    const b = makeFavorite({ id: 'b', name: 'B' });
    const c = makeFavorite({ id: 'c', name: 'C' });
    expect(
      reorderLocalTagFavorites([a, b, c], ['c', 'a', 'b']).map((v) => v.id),
    ).toEqual(['c', 'a', 'b']);
    expect(reorderLocalTagFavorites([a, b, c], ['c']).map((v) => v.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
    expect(reorderLocalTagFavorites([a, b], ['zzz', 'b', 'a']).map((v) => v.id)).toEqual([
      'b',
      'a',
    ]);
  });
});

describe('export / import (cross-device migration)', () => {
  it('exportLocalTagFavorites round-trips through importLocalTagFavorites', () => {
    const a = makeFavorite({ id: 'a', name: 'A' });
    const b = makeFavorite({ id: 'b', name: 'B' });
    writeLocalTagFavorites([a, b]);
    const blob = exportLocalTagFavorites();

    window.localStorage.clear();
    const res = importLocalTagFavorites(blob);
    expect(res).toEqual({ added: 2, skipped: 0 });
    expect(readLocalTagFavorites().map((v) => v.id).sort()).toEqual(['a', 'b']);
  });

  it('import skips id/name collisions and invalid entries', () => {
    writeLocalTagFavorites([makeFavorite({ id: 'a', name: 'A' })]);
    const incoming = JSON.stringify({
      favorites: [
        makeFavorite({ id: 'a', name: 'dup-id' }),
        makeFavorite({ id: 'x', name: 'A' }),
        { id: '', name: 'bad' },
        makeFavorite({ id: 'new', name: 'New' }),
      ],
    });
    const res = importLocalTagFavorites(incoming);
    expect(res).toEqual({ added: 1, skipped: 3 });
    expect(readLocalTagFavorites().map((v) => v.id).sort()).toEqual(['a', 'new']);
  });

  it('import throws on unparseable JSON / wrong shape', () => {
    expect(() => importLocalTagFavorites('{not json')).toThrow(/JSON/);
    expect(() => importLocalTagFavorites('42')).toThrow(/格式/);
  });

  it('import accepts a bare array', () => {
    const res = importLocalTagFavorites(JSON.stringify([makeFavorite({ id: 'z', name: 'Z' })]));
    expect(res.added).toBe(1);
    expect(readLocalTagFavorites()[0].id).toBe('z');
  });

  it('import accepts the legacy { presets: [...] } envelope', () => {
    const incoming = JSON.stringify({
      presets: [makeFavorite({ id: 'legacy', name: 'legacy' })],
    });
    const res = importLocalTagFavorites(incoming);
    expect(res.added).toBe(1);
    expect(readLocalTagFavorites()[0].id).toBe('legacy');
  });
});

describe('useLocalTagFavorites', () => {
  it('hydrates from storage and persists CRUD', () => {
    writeLocalTagFavorites([makeFavorite({ id: 'seed', name: 'seed' })]);
    const { result } = renderHook(() => useLocalTagFavorites());

    expect(result.current.hydrated).toBe(true);
    expect(result.current.favorites.map((v) => v.id)).toEqual(['seed']);

    act(() =>
      result.current.addFavorite(makeFavorite({ id: 'v2', name: 'v2' })),
    );
    expect(result.current.favorites.map((v) => v.id)).toEqual(['seed', 'v2']);
    expect(readLocalTagFavorites().map((v) => v.id)).toEqual(['seed', 'v2']);

    act(() => result.current.renameFavorite('v2', 'renamed'));
    expect(readLocalTagFavorites().find((v) => v.id === 'v2')?.name).toBe('renamed');

    act(() => result.current.deleteFavorite('seed'));
    expect(result.current.favorites.map((v) => v.id)).toEqual(['v2']);
    expect(readLocalTagFavorites().map((v) => v.id)).toEqual(['v2']);
  });

  it('hydrates from a legacy key when new key is empty', () => {
    const f = makeFavorite({ id: 'from-legacy', name: 'from-legacy' });
    window.localStorage.setItem(LEGACY_TAG_PRESETS_KEY, JSON.stringify([f]));
    const { result } = renderHook(() => useLocalTagFavorites());
    expect(result.current.favorites.map((v) => v.id)).toEqual(['from-legacy']);
  });
});
