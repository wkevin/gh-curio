import { describe, it, expect } from 'vitest';
import {
  parseSince,
  filterReposSince,
  buildReposSyncResponse,
} from '../repos-sync';
import type { RepoSummary } from '../repo-store';

function makeRepo(over: Partial<RepoSummary> = {}): RepoSummary {
  return {
    slug: 'owner/name',
    title: 'owner/name',
    description: '',
    stars: 0,
    language: null,
    tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    fetchedAt: '2025-01-01T00:00:00Z',
    createdAt: '2024-01-01T00:00:00Z',
    ...over,
  };
}

describe('parseSince', () => {
  it('returns null for missing / blank input', () => {
    expect(parseSince(null)).toBeNull();
    expect(parseSince(undefined)).toBeNull();
    expect(parseSince('')).toBeNull();
    expect(parseSince('   ')).toBeNull();
  });

  it('returns null for unparseable input', () => {
    expect(parseSince('not-a-date')).toBeNull();
    expect(parseSince('2026-13-99')).toBeNull();
  });

  it('normalizes a valid ISO string to UTC iso + epoch ms', () => {
    const p = parseSince('2026-07-03T10:00:00Z');
    expect(p).not.toBeNull();
    expect(p!.iso).toBe('2026-07-03T10:00:00.000Z');
    expect(p!.ms).toBe(Date.parse('2026-07-03T10:00:00Z'));
  });

  it('honors a timezone offset (compares as an instant, not lexically)', () => {
    // +08:00 10:00 is the same instant as 02:00Z — must normalize to UTC.
    const p = parseSince('2026-07-03T10:00:00+08:00');
    expect(p!.iso).toBe('2026-07-03T02:00:00.000Z');
  });

  it('trims surrounding whitespace', () => {
    expect(parseSince('  2026-07-03T10:00:00Z  ')!.iso).toBe('2026-07-03T10:00:00.000Z');
  });
});

describe('filterReposSince', () => {
  const repos = [
    makeRepo({ slug: 'a/new', fetchedAt: '2026-07-03T12:00:00Z' }),
    makeRepo({ slug: 'b/old', fetchedAt: '2026-07-01T12:00:00Z' }),
    makeRepo({ slug: 'c/eq', fetchedAt: '2026-07-02T00:00:00Z' }),
  ];

  it('returns everything unchanged when sinceMs is null (full snapshot)', () => {
    const out = filterReposSince(repos, null);
    expect(out).toBe(repos); // same reference — no copy
  });

  it('keeps only repos strictly newer than the cursor', () => {
    const since = Date.parse('2026-07-02T00:00:00Z');
    const out = filterReposSince(repos, since);
    expect(out.map((r) => r.slug)).toEqual(['a/new']);
  });

  it('is strictly greater — an exact fetchedAt == since is excluded', () => {
    const since = Date.parse('2026-07-01T12:00:00Z');
    const out = filterReposSince(repos, since);
    expect(out.map((r) => r.slug)).toEqual(['a/new', 'c/eq']);
    expect(out.map((r) => r.slug)).not.toContain('b/old');
  });

  it('drops repos with missing / unparseable fetchedAt when filtering', () => {
    const withBad = [
      makeRepo({ slug: 'x/empty', fetchedAt: '' }),
      makeRepo({ slug: 'y/junk', fetchedAt: 'garbage' }),
      makeRepo({ slug: 'z/ok', fetchedAt: '2026-07-05T00:00:00Z' }),
    ];
    const since = Date.parse('2026-07-01T00:00:00Z');
    expect(filterReposSince(withBad, since).map((r) => r.slug)).toEqual(['z/ok']);
  });

  it('does not mutate the input array', () => {
    const copy = [...repos];
    filterReposSince(repos, Date.parse('2026-07-02T00:00:00Z'));
    expect(repos).toEqual(copy);
  });
});

describe('buildReposSyncResponse', () => {
  const now = new Date('2026-07-03T02:05:11.123Z');
  const repos = [
    makeRepo({ slug: 'a/new', fetchedAt: '2026-07-03T12:00:00Z' }),
    makeRepo({ slug: 'b/old', fetchedAt: '2026-07-01T12:00:00Z' }),
  ];

  it('returns a full snapshot with since=null when no cursor given', () => {
    const res = buildReposSyncResponse(repos, null, now);
    expect(res.since).toBeNull();
    expect(res.count).toBe(2);
    expect(res.repos.map((r) => r.slug)).toEqual(['a/new', 'b/old']);
    expect(res.serverTime).toBe('2026-07-03T02:05:11.123Z');
  });

  it('filters by a valid cursor and echoes the normalized since', () => {
    const res = buildReposSyncResponse(repos, '2026-07-02T00:00:00+00:00', now);
    expect(res.since).toBe('2026-07-02T00:00:00.000Z');
    expect(res.count).toBe(1);
    expect(res.repos.map((r) => r.slug)).toEqual(['a/new']);
  });

  it('treats a malformed cursor as no cursor (full snapshot, since=null)', () => {
    const res = buildReposSyncResponse(repos, 'nonsense', now);
    expect(res.since).toBeNull();
    expect(res.count).toBe(2);
  });

  it('keeps count in sync with repos.length', () => {
    const res = buildReposSyncResponse(repos, '2026-07-02T00:00:00Z', now);
    expect(res.count).toBe(res.repos.length);
  });
});
