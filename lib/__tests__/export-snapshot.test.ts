/**
 * IF-22-01 — unit tests for `lib/export-snapshot.ts`.
 *
 * Covers the spec'd behavior:
 *   - `DEFAULT_EXPORT_COLUMNS` covers the canonical columns and labels
 *   - `defaultSelectedColumnIds` returns exactly the on-by-default set
 *   - `pickColumns` preserves catalog order, drops unknown ids
 *   - `rowValues` stringifies + collapses null/undefined to empty cell
 *   - `joinTags` flattens 4-dim buckets in canonical order, skips empties
 *   - `formatCreatedAt` slices ISO YYYY-MM-DD, falls back to raw input
 *
 * Pure-data tests; no React / no Node IO.
 */
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_EXPORT_COLUMNS,
  defaultSelectedColumnIds,
  joinTags,
  pickColumns,
  rowValues,
} from '../export-snapshot';
import type { RepoSummary } from '../repo-store';

function repo(overrides: Partial<RepoSummary> = {}): RepoSummary {
  return {
    slug: 'facebook__react',
    title: 'React',
    description: 'A JavaScript library',
    stars: 200_000,
    forks: 40_000,
    language: 'JavaScript',
    tags: { shape: [], modality: [], task: [], domain: [], industry: [] },
    reviewStatus: 'new',
    priority: 'P1',
    confidence: 'medium',
    fetchedAt: '2026-01-01T00:00:00Z',
    createdAt: '2013-05-24T19:37:50Z',
    license: 'MIT',
    ...overrides,
  };
}

describe('DEFAULT_EXPORT_COLUMNS', () => {
  it('has the canonical id set in canonical order', () => {
    expect(DEFAULT_EXPORT_COLUMNS.map((c) => c.id)).toEqual([
      'name',
      'slug',
      'description',
      'stars',
      'forks',
      'language',
      'license',
      'createdAt',
      'tags',
    ]);
  });

  it('marks numeric columns (stars/forks/createdAt) as right-aligned', () => {
    const ids = ['stars', 'forks', 'createdAt'];
    for (const id of ids) {
      const col = DEFAULT_EXPORT_COLUMNS.find((c) => c.id === id);
      expect(col?.alignment, `${id} should be right-aligned`).toBe('right');
    }
  });

  it('marks text columns as left-aligned', () => {
    const ids = ['name', 'slug', 'description', 'language', 'license', 'tags'];
    for (const id of ids) {
      const col = DEFAULT_EXPORT_COLUMNS.find((c) => c.id === id);
      expect(col?.alignment, `${id} should be left-aligned`).toBe('left');
    }
  });
});

describe('defaultSelectedColumnIds', () => {
  it('returns the on-by-default set', () => {
    expect(defaultSelectedColumnIds()).toEqual([
      'name',
      'slug',
      'stars',
      'forks',
      'language',
      'createdAt',
    ]);
  });
});

describe('pickColumns', () => {
  it('preserves catalog order regardless of input order', () => {
    const picked = pickColumns(['tags', 'name', 'stars']);
    expect(picked.map((c) => c.id)).toEqual(['name', 'stars', 'tags']);
  });

  it('drops unknown ids silently', () => {
    const picked = pickColumns(['name', 'nope', 'stars']);
    expect(picked.map((c) => c.id)).toEqual(['name', 'stars']);
  });

  it('returns empty for empty input', () => {
    expect(pickColumns([])).toEqual([]);
  });
});

describe('rowValues', () => {
  it('stringifies numbers and collapses null/undefined to empty', () => {
    const r = repo({ forks: undefined, license: null, stars: 0 });
    const cols = DEFAULT_EXPORT_COLUMNS.filter(
      (c) => c.id === 'forks' || c.id === 'license' || c.id === 'stars',
    );
    // Filter preserves catalog order: stars (4th), forks (5th),
    // license (7th) → ['0', '', ''].
    expect(rowValues(r, cols)).toEqual(['0', '', '']);
  });

  it('returns one value per column', () => {
    const r = repo();
    const cols = DEFAULT_EXPORT_COLUMNS;
    expect(rowValues(r, cols)).toHaveLength(cols.length);
  });

  it('formats createdAt as YYYY-MM-DD', () => {
    const r = repo({ createdAt: '2013-05-24T19:37:50Z' });
    const cols = DEFAULT_EXPORT_COLUMNS.filter((c) => c.id === 'createdAt');
    expect(rowValues(r, cols)).toEqual(['2013-05-24']);
  });

  it('returns empty cell for empty createdAt', () => {
    const r = repo({ createdAt: '' });
    const cols = DEFAULT_EXPORT_COLUMNS.filter((c) => c.id === 'createdAt');
    expect(rowValues(r, cols)).toEqual(['']);
  });
});

describe('joinTags', () => {
  it('flattens 4 dims in canonical order, skipping empties', () => {
    expect(
      joinTags({
        shape: [],
        modality: ['react', 'vue'],
        task: ['ui'],
        domain: [],
        industry: [],
      }),
    ).toBe('react, vue, ui');
  });

  it('returns empty string when all dims are empty', () => {
    expect(
      joinTags({
        shape: [],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
    ).toBe('');
  });

  it('handles a single-dim populated case', () => {
    expect(
      joinTags({
        shape: ['lib'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
    ).toBe('lib');
  });
});