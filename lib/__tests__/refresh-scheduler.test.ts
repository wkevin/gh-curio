// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  shouldRefresh,
  pickRefreshTargets,
  runBatchRefresh,
  readmeMetaFromContent,
  REFRESH_STALENESS_MS,
  STALE_README_BYTES,
  DEFAULT_PER_RUN_LIMIT,
} from '../refresh-scheduler';
import { README_TRUNCATED_MARKER } from '../github';

const NOW = new Date('2026-07-17T12:00:00Z');
const STALE_FETCHED_AT = new Date(NOW.getTime() - REFRESH_STALENESS_MS - 86_400_000).toISOString();
const FRESH_FETCHED_AT = new Date(NOW.getTime() - 60_000).toISOString();

describe('shouldRefresh — Rule 1 (staleness + GH new commit)', () => {
  it('refreshes when fetchedAt is > 14d old AND GH has a newer commit', () => {
    const r = shouldRefresh(
      { fetchedAt: STALE_FETCHED_AT, pushedAt: '2025-01-01T00:00:00Z' },
      null,
      '2026-07-10T00:00:00Z',
      NOW,
    );
    expect(r.refresh).toBe(true);
    expect(r.reasons).toContain('stale_and_gh_moved');
  });

  it('does NOT refresh when fetchedAt is fresh even if GH moved on', () => {
    const r = shouldRefresh(
      { fetchedAt: FRESH_FETCHED_AT, pushedAt: '2025-01-01T00:00:00Z' },
      null,
      '2026-07-10T00:00:00Z',
      NOW,
    );
    expect(r.refresh).toBe(false);
  });

  it('does NOT refresh when stale but GH has no newer commit', () => {
    // ghLatestCommitDate older than pushedAt — nothing new to fetch.
    const r = shouldRefresh(
      { fetchedAt: STALE_FETCHED_AT, pushedAt: '2026-01-01T00:00:00Z' },
      null,
      '2025-01-01T00:00:00Z',
      NOW,
    );
    expect(r.refresh).toBe(false);
  });

  it('skips Rule 1 when ghLatestCommitDate is null (network/rate-limit failure)', () => {
    // Healthy readme + null ghLatestCommitDate → no Rule 1 (we don't
    // know if GH moved on) AND no Rule 2 (healthy readme). Decision:
    // don't refresh; the next tick will retry the GH round-trip.
    const r = shouldRefresh(
      { fetchedAt: STALE_FETCHED_AT, pushedAt: '2025-01-01T00:00:00Z' },
      { truncated: false, sizeBytes: STALE_README_BYTES + 1024 },
      null,
      NOW,
    );
    expect(r.refresh).toBe(false);
  });
});

describe('shouldRefresh — Rule 2 (readme truncation)', () => {
  it('refreshes when readme is truncated', () => {
    const r = shouldRefresh(
      { fetchedAt: FRESH_FETCHED_AT, pushedAt: '2026-01-01T00:00:00Z' },
      { truncated: true, sizeBytes: 100_000 },
      null,
      NOW,
    );
    expect(r.refresh).toBe(true);
    expect(r.reasons).toContain('readme_truncated');
  });

  it('refreshes when readme is suspiciously small (< 5KB) — pre-M11-T2 stale 2KB readme', () => {
    const r = shouldRefresh(
      { fetchedAt: FRESH_FETCHED_AT, pushedAt: '2026-01-01T00:00:00Z' },
      { truncated: false, sizeBytes: 2048 },
      null,
      NOW,
    );
    expect(r.refresh).toBe(true);
    expect(r.reasons).toContain('readme_too_small');
  });

  it('does NOT flag a healthy 5KB+ non-truncated readme', () => {
    const r = shouldRefresh(
      { fetchedAt: FRESH_FETCHED_AT, pushedAt: '2026-01-01T00:00:00Z' },
      { truncated: false, sizeBytes: STALE_README_BYTES + 100 },
      null,
      NOW,
    );
    expect(r.refresh).toBe(false);
  });
});

describe('shouldRefresh — both rules can fire independently', () => {
  it('reports multiple reasons', () => {
    const r = shouldRefresh(
      { fetchedAt: STALE_FETCHED_AT, pushedAt: '2025-01-01T00:00:00Z' },
      { truncated: true, sizeBytes: 100 },
      '2026-07-10T00:00:00Z',
      NOW,
    );
    expect(r.refresh).toBe(true);
    expect(r.reasons).toEqual(
      expect.arrayContaining(['stale_and_gh_moved', 'readme_truncated']),
    );
  });
});

describe('readmeMetaFromContent', () => {
  it('detects the truncated marker at end of content', () => {
    const content = `# Hello\n\n${README_TRUNCATED_MARKER}\n`;
    expect(readmeMetaFromContent(content)).toEqual({
      truncated: true,
      sizeBytes: content.length,
    });
  });

  it('detects the marker without trailing newline', () => {
    const content = `# Hello\n\n${README_TRUNCATED_MARKER}`;
    expect(readmeMetaFromContent(content)?.truncated).toBe(true);
  });

  it('reports false for non-truncated content', () => {
    expect(readmeMetaFromContent('# Hello world')?.truncated).toBe(false);
  });

  it('returns null for null input', () => {
    expect(readmeMetaFromContent(null)).toBeNull();
  });
});

describe('pickRefreshTargets', () => {
  function mockOctokit(latestByOwner: Record<string, string | null>) {
    const listCommits = vi.fn(async (args: { owner: string; repo: string }) => {
      const date = latestByOwner[`${args.owner}/${args.repo}`] ?? null;
      return { data: date ? [{ commit: { author: { date } } }] : [] };
    });
    return { repos: { listCommits } } as unknown as Parameters<typeof pickRefreshTargets>[2];
  }

  it('skips the GitHub round-trip for fresh repos', async () => {
    const listCommits = vi.fn(async () => ({ data: [] }));
    const gh = { repos: { listCommits } } as unknown as Parameters<typeof pickRefreshTargets>[2];
    const targets = await pickRefreshTargets(
      [
        {
          slug: 'owner/fresh',
          url: 'https://github.com/owner/fresh',
          fetchedAt: FRESH_FETCHED_AT,
          pushedAt: '2026-01-01T00:00:00Z',
        },
      ],
      new Map(),
      gh,
      NOW,
    );
    expect(targets).toEqual([]);
    expect(listCommits).not.toHaveBeenCalled();
  });

  it('picks stale repos when GH has a newer commit', async () => {
    const gh = mockOctokit({ 'owner/stale': '2026-07-10T00:00:00Z' });
    const targets = await pickRefreshTargets(
      [
        {
          slug: 'owner/stale',
          url: 'https://github.com/owner/stale',
          fetchedAt: STALE_FETCHED_AT,
          pushedAt: '2025-01-01T00:00:00Z',
        },
      ],
      new Map(),
      gh,
      NOW,
    );
    expect(targets).toHaveLength(1);
    expect(targets[0]?.slug).toBe('owner/stale');
  });

  it('returns Rule 2 candidates without the GH round-trip', async () => {
    const gh = mockOctokit({});
    const targets = await pickRefreshTargets(
      [
        {
          slug: 'owner/truncated',
          url: 'https://github.com/owner/truncated',
          fetchedAt: FRESH_FETCHED_AT,
          pushedAt: '2026-01-01T00:00:00Z',
        },
      ],
      new Map([['owner/truncated', { truncated: true, sizeBytes: 100_000 }]]),
      gh,
      NOW,
    );
    expect(targets).toHaveLength(1);
    expect(targets[0]?.reasons).toContain('readme_truncated');
  });
});

describe('runBatchRefresh — per-run limit', () => {
  it('truncates to perRunLimit', async () => {
    const targets = Array.from({ length: 25 }, (_, i) => ({
      slug: `owner/repo-${i}`,
      reasons: ['stale_and_gh_moved'],
    }));
    const results = await runBatchRefresh(targets, async (slug) => {
      // all succeed
    }, 10);
    expect(results).toHaveLength(10); // only 10 actually ran
  });

  it('captures per-target success and failure', async () => {
    const results = await runBatchRefresh(
      [
        { slug: 'owner/ok', reasons: [] },
        { slug: 'owner/fail', reasons: [] },
      ],
      async (slug) => {
        if (slug === 'owner/fail') throw new Error('boom');
      },
      10,
    );
    expect(results).toEqual([
      { slug: 'owner/ok', ok: true },
      { slug: 'owner/fail', ok: false, reason: 'boom' },
    ]);
  });

  it('uses DEFAULT_PER_RUN_LIMIT when perRunLimit is omitted', async () => {
    const targets = Array.from({ length: DEFAULT_PER_RUN_LIMIT + 5 }, (_, i) => ({
      slug: `owner/repo-${i}`,
      reasons: [],
    }));
    const refreshOne = vi.fn(async () => {});
    const results = await runBatchRefresh(targets, refreshOne);
    expect(results).toHaveLength(DEFAULT_PER_RUN_LIMIT);
  });
});
