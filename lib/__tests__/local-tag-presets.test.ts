// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  LOCAL_TAG_PRESETS_KEY,
  readLocalTagPresets,
  writeLocalTagPresets,
  addLocalTagPreset,
  deleteLocalTagPreset,
  renameLocalTagPreset,
  exportLocalTagPresets,
  importLocalTagPresets,
  reorderLocalTagPresets,
} from '../local-tag-presets';
import { useLocalTagPresets } from '../use-local-tag-presets';
import type { RepoPreset } from '../tag-presets-schema';

/**
 * IF-04-13 — local-tag-presets unit tests.
 *
 * jsdom gives us a real `window.localStorage`. Covers happy-path CRUD,
 * corruption tolerance (must degrade to `[]`, never throw), the envelope
 * form, and the hydration-safe hook.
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

beforeEach(() => {
  window.localStorage.clear();
});

describe('readLocalTagPresets / writeLocalTagPresets', () => {
  it('round-trips a view through storage', () => {
    const v = makeView();
    expect(writeLocalTagPresets([v])).toBe(true);
    expect(readLocalTagPresets()).toEqual([v]);
  });

  it('returns [] when the key is absent', () => {
    expect(readLocalTagPresets()).toEqual([]);
  });

  it('returns [] on unparseable JSON (corruption), does not throw', () => {
    window.localStorage.setItem(LOCAL_TAG_PRESETS_KEY, '{not json');
    expect(() => readLocalTagPresets()).not.toThrow();
    expect(readLocalTagPresets()).toEqual([]);
  });

  it('skips schema-invalid entries but keeps valid ones', () => {
    const good = makeView({ id: 'good', name: 'good' });
    window.localStorage.setItem(
      LOCAL_TAG_PRESETS_KEY,
      JSON.stringify([good, { id: '', name: 'bad' }, { garbage: true }]),
    );
    expect(readLocalTagPresets()).toEqual([good]);
  });

  it('accepts the { presets: [...] } envelope form (exported file paste)', () => {
    const v = makeView();
    window.localStorage.setItem(LOCAL_TAG_PRESETS_KEY, JSON.stringify({ presets: [v] }));
    expect(readLocalTagPresets()).toEqual([v]);
  });

  it('migrates legacy `only` mode to `include` on read', () => {
    const legacy = {
      ...makeView(),
      tags: [{ dim: 'task', slug: 'generation', mode: 'only' }],
    };
    window.localStorage.setItem(LOCAL_TAG_PRESETS_KEY, JSON.stringify([legacy]));
    expect(readLocalTagPresets()[0].tags[0].mode).toBe('include');
  });
});

describe('pure mutators', () => {
  it('addLocalTagPreset rejects id + name collisions', () => {
    const a = makeView({ id: 'a', name: 'A' });
    expect(addLocalTagPreset([], a)).toEqual([a]);
    expect(() => addLocalTagPreset([a], makeView({ id: 'a', name: 'B' }))).toThrow(/collision/);
    expect(() => addLocalTagPreset([a], makeView({ id: 'b', name: 'A' }))).toThrow(/already exists/);
  });

  it('deleteLocalTagPreset is a no-op for a missing id', () => {
    const a = makeView({ id: 'a', name: 'A' });
    expect(deleteLocalTagPreset([a], 'nope')).toEqual([a]);
    expect(deleteLocalTagPreset([a], 'a')).toEqual([]);
  });

  it('renameLocalTagPreset throws on missing id and on duplicate name', () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    expect(() => renameLocalTagPreset([a], 'nope', 'X')).toThrow(/not found/);
    expect(() => renameLocalTagPreset([a, b], 'a', 'B')).toThrow(/already exists/);
    expect(renameLocalTagPreset([a, b], 'a', 'A2')[0].name).toBe('A2');
    // renaming to its own name is fine
    expect(renameLocalTagPreset([a], 'a', 'A')[0].name).toBe('A');
  });

  it('reorderLocalTagPresets reorders by id and appends unmentioned views', () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    const c = makeView({ id: 'c', name: 'C' });
    expect(reorderLocalTagPresets([a, b, c], ['c', 'a', 'b']).map((v) => v.id)).toEqual(['c', 'a', 'b']);
    // partial order: only 'c' named → moves to front, rest keep order
    expect(reorderLocalTagPresets([a, b, c], ['c']).map((v) => v.id)).toEqual(['c', 'a', 'b']);
    // unknown id ignored
    expect(reorderLocalTagPresets([a, b], ['zzz', 'b', 'a']).map((v) => v.id)).toEqual(['b', 'a']);
  });
});

describe('export / import (cross-device migration)', () => {
  it('exportLocalTagPresets round-trips through importLocalTagPresets', () => {
    const a = makeView({ id: 'a', name: 'A' });
    const b = makeView({ id: 'b', name: 'B' });
    writeLocalTagPresets([a, b]);
    const blob = exportLocalTagPresets();

    // Fresh device: empty storage, import the blob.
    window.localStorage.clear();
    const res = importLocalTagPresets(blob);
    expect(res).toEqual({ added: 2, skipped: 0 });
    expect(readLocalTagPresets().map((v) => v.id).sort()).toEqual(['a', 'b']);
  });

  it('import skips id/name collisions and invalid entries', () => {
    writeLocalTagPresets([makeView({ id: 'a', name: 'A' })]);
    const incoming = JSON.stringify({
      presets: [
        makeView({ id: 'a', name: 'dup-id' }), // id collision → skip
        makeView({ id: 'x', name: 'A' }), // name collision → skip
        { id: '', name: 'bad' }, // schema-invalid → skip
        makeView({ id: 'new', name: 'New' }), // added
      ],
    });
    const res = importLocalTagPresets(incoming);
    expect(res).toEqual({ added: 1, skipped: 3 });
    expect(readLocalTagPresets().map((v) => v.id).sort()).toEqual(['a', 'new']);
  });

  it('import throws on unparseable JSON / wrong shape', () => {
    expect(() => importLocalTagPresets('{not json')).toThrow(/JSON/);
    expect(() => importLocalTagPresets('42')).toThrow(/格式/);
  });

  it('import accepts a bare array (not just the envelope)', () => {
    const res = importLocalTagPresets(JSON.stringify([makeView({ id: 'z', name: 'Z' })]));
    expect(res.added).toBe(1);
    expect(readLocalTagPresets()[0].id).toBe('z');
  });
});

describe('useLocalTagPresets', () => {
  it('hydrates from storage and persists CRUD', () => {
    writeLocalTagPresets([makeView({ id: 'seed', name: 'seed' })]);
    const { result } = renderHook(() => useLocalTagPresets());

    // After the effect runs, it is hydrated with the seed view.
    expect(result.current.hydrated).toBe(true);
    expect(result.current.presets.map((v) => v.id)).toEqual(['seed']);

    act(() => result.current.addPreset(makeView({ id: 'v2', name: 'v2' })));
    expect(result.current.presets.map((v) => v.id)).toEqual(['seed', 'v2']);
    expect(readLocalTagPresets().map((v) => v.id)).toEqual(['seed', 'v2']);

    act(() => result.current.renamePreset('v2', 'renamed'));
    expect(readLocalTagPresets().find((v) => v.id === 'v2')?.name).toBe('renamed');

    act(() => result.current.deletePreset('seed'));
    expect(result.current.presets.map((v) => v.id)).toEqual(['v2']);
    expect(readLocalTagPresets().map((v) => v.id)).toEqual(['v2']);
  });
});
