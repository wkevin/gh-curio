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
