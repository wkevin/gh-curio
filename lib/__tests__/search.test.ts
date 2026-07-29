import { describe, it, expect } from 'vitest';
import {
  buildSearchIndex,
  searchRepos,
  filterReposByHits,
  hitTermsBySlug,
  FIELD_BOOSTS,
} from '../search';
import type { RepoSearchDoc, RepoSummary } from '../repo-store';

function makeDoc(over: Partial<RepoSearchDoc> = {}): RepoSearchDoc {
  return {
    slug: 'owner/name',
    title: 'Owner/Name',
    description: '',
    body: '',
    ...over,
  };
}

function makeSummary(slug: string): RepoSummary {
  return {
    slug,
    title: slug,
    description: '',
    stars: 0,
    language: null,
    tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    fetchedAt: '2025-01-01T00:00:00Z',
    createdAt: '2024-01-01T00:00:00Z',
  };
}

describe('buildSearchIndex + searchRepos', () => {
  it('returns null for an empty / whitespace query', () => {
    const index = buildSearchIndex([makeDoc({ slug: 'a/b', title: 'foo' })]);
    expect(searchRepos(index, '')).toBeNull();
    expect(searchRepos(index, '   ')).toBeNull();
  });

  it('returns no hits when the index is empty', () => {
    const index = buildSearchIndex([]);
    const hits = searchRepos(index, 'foo');
    expect(hits).toEqual([]);
  });

  it('returns no hits when no doc matches', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'a/b', title: 'react' }),
      makeDoc({ slug: 'c/d', title: 'vue' }),
    ]);
    expect(searchRepos(index, 'svelte')).toEqual([]);
  });

  it('matches across title (single field)', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'a/b', title: 'react' }),
      makeDoc({ slug: 'c/d', title: 'vue' }),
    ]);
    const hits = searchRepos(index, 'react');
    expect(hits).not.toBeNull();
    expect(hits!.map((h) => h.slug)).toEqual(['a/b']);
  });

  it('matches across description', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'a/b', title: 'foo', description: 'A reactive UI library' }),
    ]);
    const hits = searchRepos(index, 'reactive');
    expect(hits!.map((h) => h.slug)).toEqual(['a/b']);
  });

  it('matches across body (note)', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'a/b', title: 'foo', body: 'thoughts on neumorphism' }),
    ]);
    const hits = searchRepos(index, 'neumorphism');
    expect(hits!.map((h) => h.slug)).toEqual(['a/b']);
  });

  it('supports prefix search so "neu" matches "neumorphism"', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'a/b', title: 'neumorphism' }),
    ]);
    const hits = searchRepos(index, 'neu');
    expect(hits!.map((h) => h.slug)).toEqual(['a/b']);
  });

  it('ranks title matches above body matches (boost)', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'body/b', title: 'irrelevant', body: 'alpha beta gamma' }),
      makeDoc({ slug: 'title/t', title: 'alpha' }),
    ]);
    const hits = searchRepos(index, 'alpha');
    expect(hits!.map((h) => h.slug)).toEqual(['title/t', 'body/b']);
    // Sanity check: title boost really is higher than body.
    expect(FIELD_BOOSTS.title).toBeGreaterThan(FIELD_BOOSTS.body);
  });

  it('returns the matched query terms for highlighting', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'a/b', title: 'react router' }),
    ]);
    const hits = searchRepos(index, 'router');
    expect(hits).not.toBeNull();
    expect(hits!.length).toBe(1);
    // The terms field is MiniSearch's post-tokenization list, so it
    // may differ from the raw query — but it must be a non-empty
    // lowercase string array.
    expect(Array.isArray(hits![0].queryTerms)).toBe(true);
    expect(hits![0].queryTerms.every((t) => t === t.toLowerCase())).toBe(true);
  });
});

describe('filterReposByHits', () => {
  const repos = [makeSummary('a/b'), makeSummary('c/d'), makeSummary('e/f')];

  it('returns the input unchanged when hits is null (empty query)', () => {
    const out = filterReposByHits(repos, null);
    expect(out).toEqual(repos);
  });

  it('returns an empty list when hits is []', () => {
    expect(filterReposByHits(repos, [])).toEqual([]);
  });

  it('keeps the input order (preserves server-side sort)', () => {
    const index = buildSearchIndex([
      makeDoc({ slug: 'a/b', title: 'foo' }),
      makeDoc({ slug: 'c/d', title: 'foo' }),
      makeDoc({ slug: 'e/f', title: 'bar' }),
    ]);
    const hits = searchRepos(index, 'foo');
    const out = filterReposByHits(repos, hits);
    // Server provided [a/b, c/d, e/f]; hits match a/b, c/d; result must
    // follow the input order, not the search-result order.
    expect(out.map((r) => r.slug)).toEqual(['a/b', 'c/d']);
  });

  it('preserves extra fields on the input rows', () => {
    const custom = { ...makeSummary('a/b'), stars: 42 };
    const out = filterReposByHits([custom], [
      { slug: 'a/b', queryTerms: ['foo'] },
    ]);
    expect(out[0]?.stars).toBe(42);
  });
});

describe('hitTermsBySlug', () => {
  it('returns an empty map for null hits', () => {
    expect(hitTermsBySlug(null).size).toBe(0);
  });

  it('returns an empty map for empty hits', () => {
    expect(hitTermsBySlug([]).size).toBe(0);
  });

  it('indexes terms by slug', () => {
    const map = hitTermsBySlug([
      { slug: 'a/b', queryTerms: ['foo', 'bar'] },
      { slug: 'c/d', queryTerms: ['baz'] },
    ]);
    expect(map.get('a/b')).toEqual(['foo', 'bar']);
    expect(map.get('c/d')).toEqual(['baz']);
    expect(map.size).toBe(2);
  });

  it('keeps the longer term list when the same slug repeats', () => {
    const map = hitTermsBySlug([
      { slug: 'a/b', queryTerms: ['one'] },
      { slug: 'a/b', queryTerms: ['one', 'two', 'three'] },
    ]);
    expect(map.get('a/b')).toEqual(['one', 'two', 'three']);
  });
});
