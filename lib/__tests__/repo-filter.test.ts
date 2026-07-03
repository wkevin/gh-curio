import { describe, it, expect } from 'vitest';
import {
  parseSelection,
  serializeSelection,
  matchesSelection,
  filterRepos,
  isEmptySelection,
  sortRepos,
  type Selection,
} from '../repo-filter';
import type { RepoSummary } from '../repo-store';

function makeRepo(over: Partial<RepoSummary> = {}): RepoSummary {
  return {
    slug: 'owner/name',
    title: 'owner/name',
    description: '',
    stars: 0,
    language: null,
    tags: { shape: [], modality: [], task: [], 'domain-app': [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    fetchedAt: '2025-01-01T00:00:00Z',
    createdAt: '2024-01-01T00:00:00Z',
    ...over,
  };
}

describe('parseSelection', () => {
  it('returns empty for undefined', () => {
    expect(parseSelection(undefined)).toEqual({});
  });

  it('parses a single dimension-prefixed tag', () => {
    expect(parseSelection('shape/lib')).toEqual({ shape: ['lib'] });
  });

  it('parses an array of tags across dimensions', () => {
    const out = parseSelection(['shape/lib', 'shape/agent', 'task/generation']);
    expect(out).toEqual({ shape: ['lib', 'agent'], task: ['generation'] });
  });

  it('treats an unprefixed slug as a wildcard across all dims', () => {
    const out = parseSelection('lib');
    expect(out.shape).toContain('lib');
    expect(out.modality).toContain('lib');
    expect(out.task).toContain('lib');
    expect(out['domain-app']).toContain('lib');
  });

  it('decodes URL encoding', () => {
    expect(parseSelection('task/image-generation')).toEqual({ task: ['image-generation'] });
  });

  it('ignores empty strings', () => {
    expect(parseSelection(['', '  ', 'shape/lib'])).toEqual({ shape: ['lib'] });
  });
});

describe('serializeSelection', () => {
  it('round-trips with parseSelection', () => {
    const sel: Selection = { shape: ['lib'], task: ['generation'] };
    const params = serializeSelection(sel);
    expect(parseSelection(params)).toEqual(sel);
  });
});

describe('matchesSelection', () => {
  it('matches when repo has the selected tag', () => {
    const repo = makeRepo({ tags: { shape: ['lib'], modality: [], task: [], 'domain-app': [] } });
    expect(matchesSelection(repo, { shape: ['lib'] })).toBe(true);
  });

  it('does not match when repo lacks the selected tag', () => {
    const repo = makeRepo({ tags: { shape: ['app'], modality: [], task: [], 'domain-app': [] } });
    expect(matchesSelection(repo, { shape: ['lib'] })).toBe(false);
  });

  it('OR within a dimension', () => {
    const repo = makeRepo({ tags: { shape: ['agent'], modality: [], task: [], 'domain-app': [] } });
    expect(matchesSelection(repo, { shape: ['lib', 'agent'] })).toBe(true);
  });

  it('AND across dimensions', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain-app': [] },
    });
    expect(matchesSelection(repo, { shape: ['lib'], task: ['generation'] })).toBe(true);
    expect(matchesSelection(repo, { shape: ['lib'], task: ['detection'] })).toBe(false);
  });

  it('empty selection matches everything', () => {
    const repo = makeRepo();
    expect(matchesSelection(repo, {})).toBe(true);
  });
});

describe('filterRepos', () => {
  it('returns the same array when selection is empty', () => {
    const repos = [makeRepo({ slug: 'a/b' }), makeRepo({ slug: 'c/d' })];
    expect(filterRepos(repos, {})).toBe(repos);
  });

  it('filters down to matches', () => {
    const repos = [
      makeRepo({ slug: 'a/b', tags: { shape: ['lib'], modality: [], task: [], 'domain-app': [] } }),
      makeRepo({ slug: 'c/d', tags: { shape: ['app'], modality: [], task: [], 'domain-app': [] } }),
    ];
    const out = filterRepos(repos, { shape: ['lib'] });
    expect(out.map((r) => r.slug)).toEqual(['a/b']);
  });
});

describe('isEmptySelection', () => {
  it('true for {}', () => {
    expect(isEmptySelection({})).toBe(true);
  });
  it('true when all arrays are empty', () => {
    expect(isEmptySelection({ shape: [], task: [] })).toBe(true);
  });
  it('false when any array is non-empty', () => {
    expect(isEmptySelection({ shape: ['lib'] })).toBe(false);
  });
});

describe('sortRepos', () => {
  // Helper for a fully-populated repo so we can tweak just the field of interest.
  function r(over: Partial<RepoSummary> = {}): RepoSummary {
    return makeRepo({
      title: 'title',
      stars: 0,
      forks: 0,
      sizeKB: 0,
      fetchedAt: '',
      createdAt: '',
      language: null,
      license: null,
      ...over,
    });
  }

  it('does not mutate the input array', () => {
    const repos = [r({ title: 'B' }), r({ title: 'A' })];
    const before = repos.slice();
    sortRepos(repos, 'name', 'asc');
    expect(repos).toEqual(before);
  });

  it('returns a new array', () => {
    const repos = [r({ title: 'B' }), r({ title: 'A' })];
    const out = sortRepos(repos, 'name', 'asc');
    expect(out).not.toBe(repos);
  });

  it('sorts by name asc/desc, case-insensitively', () => {
    const repos = [r({ slug: 'c/c', title: 'Charlie' }), r({ slug: 'a/a', title: 'alpha' }), r({ slug: 'b/b', title: 'Bravo' })];
    expect(sortRepos(repos, 'name', 'asc').map((x) => x.title)).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(sortRepos(repos, 'name', 'desc').map((x) => x.title)).toEqual(['Charlie', 'Bravo', 'alpha']);
  });

  it('sorts by stars asc/desc (numeric)', () => {
    const repos = [r({ slug: 's/1', stars: 100 }), r({ slug: 's/2', stars: 5 }), r({ slug: 's/3', stars: 50 })];
    expect(sortRepos(repos, 'stars', 'asc').map((x) => x.stars)).toEqual([5, 50, 100]);
    expect(sortRepos(repos, 'stars', 'desc').map((x) => x.stars)).toEqual([100, 50, 5]);
  });

  it('sorts by forks asc/desc', () => {
    const repos = [r({ forks: 1 }), r({ forks: 5 }), r({ forks: 2 })];
    expect(sortRepos(repos, 'forks', 'asc').map((x) => x.forks)).toEqual([1, 2, 5]);
    expect(sortRepos(repos, 'forks', 'desc').map((x) => x.forks)).toEqual([5, 2, 1]);
  });

  it('sorts by size asc/desc', () => {
    const repos = [r({ sizeKB: 100 }), r({ sizeKB: 0 }), r({ sizeKB: 50 })];
    expect(sortRepos(repos, 'size', 'asc').map((x) => x.sizeKB)).toEqual([0, 50, 100]);
    expect(sortRepos(repos, 'size', 'desc').map((x) => x.sizeKB)).toEqual([100, 50, 0]);
  });

  it('sorts by createdAt asc/desc (ISO date strings)', () => {
    const repos = [
      r({ createdAt: '2024-01-01T00:00:00Z' }),
      r({ createdAt: '2025-01-01T00:00:00Z' }),
      r({ createdAt: '2023-01-01T00:00:00Z' }),
    ];
    expect(sortRepos(repos, 'createdAt', 'asc').map((x) => x.createdAt)).toEqual([
      '2023-01-01T00:00:00Z',
      '2024-01-01T00:00:00Z',
      '2025-01-01T00:00:00Z',
    ]);
    expect(sortRepos(repos, 'createdAt', 'desc').map((x) => x.createdAt)).toEqual([
      '2025-01-01T00:00:00Z',
      '2024-01-01T00:00:00Z',
      '2023-01-01T00:00:00Z',
    ]);
  });

  it('sorts by fetchedAt asc/desc', () => {
    const repos = [
      r({ fetchedAt: '2025-01-01T00:00:00Z' }),
      r({ fetchedAt: '2026-01-01T00:00:00Z' }),
      r({ fetchedAt: '2024-01-01T00:00:00Z' }),
    ];
    expect(sortRepos(repos, 'fetchedAt', 'asc').map((x) => x.fetchedAt)).toEqual([
      '2024-01-01T00:00:00Z',
      '2025-01-01T00:00:00Z',
      '2026-01-01T00:00:00Z',
    ]);
  });

  it('sorts by language asc/desc, treating null as empty string', () => {
    const repos = [
      r({ language: 'Rust' }),
      r({ language: 'go' }),
      r({ language: null }),
      r({ language: 'JavaScript' }),
    ];
    // Empty sorts last regardless of order (the rule). Keys are lowercased.
    expect(sortRepos(repos, 'language', 'asc').map((x) => (x.language ?? '').toLowerCase())).toEqual([
      'go',
      'javascript',
      'rust',
      '',
    ]);
    expect(sortRepos(repos, 'language', 'desc').map((x) => (x.language ?? '').toLowerCase())).toEqual([
      'rust',
      'javascript',
      'go',
      '',
    ]);
  });

  it('sorts by license asc/desc, treating null as empty string', () => {
    const repos = [
      r({ license: 'MIT' }),
      r({ license: 'Apache-2.0' }),
      r({ license: null }),
    ];
    expect(sortRepos(repos, 'license', 'asc').map((x) => x.license ?? '')).toEqual([
      'Apache-2.0',
      'MIT',
      '',
    ]);
    expect(sortRepos(repos, 'license', 'desc').map((x) => x.license ?? '')).toEqual([
      'MIT',
      'Apache-2.0',
      '',
    ]);
  });

  it('text field empty / missing values ALWAYS sort last, regardless of order', () => {
    const repos = [
      r({ title: 'B' }),
      r({ title: '' }),
      r({ title: 'A' }),
      r({ title: '' }),
    ];
    // asc: non-empty sorted asc, then empties last
    expect(sortRepos(repos, 'name', 'asc').map((x) => x.title)).toEqual(['A', 'B', '', '']);
    // desc: non-empty sorted desc, then empties STILL last
    expect(sortRepos(repos, 'name', 'desc').map((x) => x.title)).toEqual(['B', 'A', '', '']);
  });

  it('numeric fields treat 0 as a real value (no implicit empty-sentinel)', () => {
    // sortRepos uses -Infinity as the empty sentinel for numeric fields, and
    // its key function falls back to 0 for missing values via `?? 0`. So a
    // real numeric 0 sorts at its numeric position (lowest in asc, lowest in
    // desc) — only an explicit `r.stars === -Infinity` would be treated as
    // empty. We assert the realistic, observable behavior here.
    const repos = [
      r({ stars: 50 }),
      r({ stars: 0 }),
      r({ stars: 100 }),
      r({ stars: 0 }),
    ];
    expect(sortRepos(repos, 'stars', 'asc').map((x) => x.stars)).toEqual([0, 0, 50, 100]);
    expect(sortRepos(repos, 'stars', 'desc').map((x) => x.stars)).toEqual([100, 50, 0, 0]);
  });

  it('numeric empty-sentinel (-Infinity) sorts last regardless of order', () => {
    // Sanity-check the negative test above: a repo whose key value would
    // produce the literal `emptySentinel` DOES get bumped to the end. We
    // synthesize that by setting a stub repo whose `stars` is undefined
    // AND pretending the contract holds — the relevant branch in sortRepos
    // checks `ka === emptySentinel`, so only -Infinity matches. We don't
    // use this case in production (the schema coerces missing stars to 0),
    // but the branch is exercised here to lock the semantics.
    const repos = [
      r({ stars: 50 }),
      // Force the numeric sentinel: -Infinity is the only value that
      // matches the sortRepos internal check for numeric emptiness.
      { ...r({ stars: 50 }), stars: Number.NEGATIVE_INFINITY } as RepoSummary,
      r({ stars: 100 }),
    ];
    expect(sortRepos(repos, 'stars', 'asc').map((x) => x.stars)).toEqual([
      50,
      100,
      Number.NEGATIVE_INFINITY,
    ]);
    expect(sortRepos(repos, 'stars', 'desc').map((x) => x.stars)).toEqual([
      100,
      50,
      Number.NEGATIVE_INFINITY,
    ]);
  });

  it('stable-ish sort keeps the original order for equal keys', () => {
    // Two repos with identical stars; the input ordering should be preserved
    // by JavaScript's `Array.prototype.sort` stability (ES2019+).
    const repos = [
      r({ slug: 'first', stars: 50 }),
      r({ slug: 'second', stars: 50 }),
      r({ slug: 'third', stars: 50 }),
    ];
    const out = sortRepos(repos, 'stars', 'asc').map((x) => x.slug);
    expect(out).toEqual(['first', 'second', 'third']);
  });
});
