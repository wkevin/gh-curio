import { describe, it, expect } from 'vitest';
import {
  parseSelection,
  serializeSelection,
  matchesSelection,
  filterRepos,
  isEmptySelection,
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
