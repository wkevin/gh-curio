// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  LOCAL_VIEWS_KEY,
  readLocalViews,
  writeLocalViews,
  addLocalView,
  deleteLocalView,
  renameLocalView,
  exportLocalViews,
  importLocalViews,
  reorderLocalViews,
  useLocalViews,
} from '../local-views';
import type { SavedView } from '../view-schema';

/**
 * IF-04-13 — local-views unit tests.
 *
 * jsdom gives us a real `window.localStorage`. Covers happy-path CRUD,
 * corruption tolerance (must degrade to `[]`, never throw), the envelope
 * form, and the hydration-safe hook.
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

beforeEach(() => {
  window.localStorage.clear();
});

describe('readLocalViews / writeLocalViews', () => {
  it('round-trips a view through storage', () => {
    const v = makeView();
    expect(writeLocalViews([v])).toBe(true);
    expect(readLocalViews()).toEqual([v]);
  });

  it('returns [] when the key is absent', () => {
    expect(readLocalViews()).toEqual([]);
  });

  it('returns [] on unparseable JSON (corruption), does not throw', () => {
    window.localStorage.setItem(LOCAL_VIEWS_KEY, '{not json');
    expect(() => readLocalViews()).not.toThrow();
    expect(readLocalViews()).toEqual([]);
  });

  it('skips schema-invalid entries but keeps valid ones', () => {
    const good = makeView({ id: 'good', name: 'good' });
    window.localStorage.setItem(
      LOCAL_VIEWS_KEY,
      JSON.stringify([good, { id: '', name: 'bad' }, { garbage: true }]),
    );
    expect(readLocalViews()).toEqual([good]);
  });

  it('accepts the { views: [...] } envelope form (exported file paste)', () => {
    const v = makeView();
    window.localStorage.setItem(LOCAL_VIEWS_KEY, JSON.stringify({ views: [v] }));
    expect(readLocalViews()).toEqual([v]);
  });

  it('migrates legacy `only` mode to `include` on read', () => {
    const legacy = {
      ...makeView(),
      tags: [{ dim: 'task', slug: 'generation', mode: 'only' }],
    };
    window.localStorage.setItem(LOCAL_VIEWS_KEY, JSON.stringify([legacy]));
    expect(readLocalViews()[0].tags[0].mode).toBe('include');
  });
});

describe('pure mutators', () => {
  it('addLocalView rejects id + name collisions', () => {
    const a = makeView({ id: 'a', name: 'A' });
    expect(addLocalView([], a)).toEqual([a]);
    expect(() => addLocalView([a], makeView({ id: 'a', name: 'B' }))).toThrow(/collision/);
    expect(() => addLocalView([a], makeView({ id: 'b', name: 'A' }))).toThrow(/already exists/);
  });

  it('deleteLocalView is a no-op for a missing id', () => {
    const a = makeView({ id: 'a', name: 'A' });
    expect(deleteLocalView([a], 'nope')).toEqual([a]);
    expect(deleteLocalView([a], 'a')).toEqual([]);
  });

  it('renameLocalView throws on missing id and on duplicate name', () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    expect(() => renameLocalView([a], 'nope', 'X')).toThrow(/not found/);
    expect(() => renameLocalView([a, b], 'a', 'B')).toThrow(/already exists/);
    expect(renameLocalView([a, b], 'a', 'A2')[0].name).toBe('A2');
    // renaming to its own name is fine
    expect(renameLocalView([a], 'a', 'A')[0].name).toBe('A');
  });

  it('reorderLocalViews reorders by id and appends unmentioned views', () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    const c = makeView({ id: 'c', name: 'C' });
    expect(reorderLocalViews([a, b, c], ['c', 'a', 'b']).map((v) => v.id)).toEqual(['c', 'a', 'b']);
    // partial order: only 'c' named → moves to front, rest keep order
    expect(reorderLocalViews([a, b, c], ['c']).map((v) => v.id)).toEqual(['c', 'a', 'b']);
    // unknown id ignored
    expect(reorderLocalViews([a, b], ['zzz', 'b', 'a']).map((v) => v.id)).toEqual(['b', 'a']);
  });
});

describe('export / import (cross-device migration)', () => {
  it('exportLocalViews round-trips through importLocalViews', () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    writeLocalViews([a, b]);
    const blob = exportLocalViews();

    // Fresh device: empty storage, import the blob.
    window.localStorage.clear();
    const res = importLocalViews(blob);
    expect(res).toEqual({ added: 2, skipped: 0 });
    expect(readLocalViews().map((v) => v.id).sort()).toEqual(['a', 'b']);
  });

  it('import skips id/name collisions and invalid entries', () => {
    writeLocalViews([makeView({ id: 'a', name: 'A' })]);
    const incoming = JSON.stringify({
      views: [
        makeView({ id: 'a', name: 'dup-id' }), // id collision → skip
        makeView({ id: 'x', name: 'A' }), // name collision → skip
        { id: '', name: 'bad' }, // schema-invalid → skip
        makeView({ id: 'new', name: 'New' }), // added
      ],
    });
    const res = importLocalViews(incoming);
    expect(res).toEqual({ added: 1, skipped: 3 });
    expect(readLocalViews().map((v) => v.id).sort()).toEqual(['a', 'new']);
  });

  it('import throws on unparseable JSON / wrong shape', () => {
    expect(() => importLocalViews('{not json')).toThrow(/JSON/);
    expect(() => importLocalViews('42')).toThrow(/格式/);
  });

  it('import accepts a bare array (not just the envelope)', () => {
    const res = importLocalViews(JSON.stringify([makeView({ id: 'z', name: 'Z' })]));
    expect(res.added).toBe(1);
    expect(readLocalViews()[0].id).toBe('z');
  });
});

describe('useLocalViews', () => {
  it('hydrates from storage and persists CRUD', () => {
    writeLocalViews([makeView({ id: 'seed', name: 'seed' })]);
    const { result } = renderHook(() => useLocalViews());

    // After the effect runs, it is hydrated with the seed view.
    expect(result.current.hydrated).toBe(true);
    expect(result.current.views.map((v) => v.id)).toEqual(['seed']);

    act(() => result.current.addView(makeView({ id: 'v2', name: 'v2' })));
    expect(result.current.views.map((v) => v.id)).toEqual(['seed', 'v2']);
    expect(readLocalViews().map((v) => v.id)).toEqual(['seed', 'v2']);

    act(() => result.current.renameView('v2', 'renamed'));
    expect(readLocalViews().find((v) => v.id === 'v2')?.name).toBe('renamed');

    act(() => result.current.deleteView('seed'));
    expect(result.current.views.map((v) => v.id)).toEqual(['v2']);
    expect(readLocalViews().map((v) => v.id)).toEqual(['v2']);
  });
});
