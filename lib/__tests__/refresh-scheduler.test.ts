// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  shouldRefresh,
  pickRefreshTargets,
  readReadmeMetas,
  readmeHasTruncatedMarker,
  isAutoRefreshEnabled,
  readThresholdDays,
  readPerRunLimit,
  runOnce,
  computeNextDelayMs,
  startDaemon,
  stopDaemon,
  setEnabled,
  getStatus,
} from '../refresh-scheduler';

// refresh-scheduler depends on these repo-store APIs — stub per-test.
vi.mock('../repo-store', () => ({
  listRepos: vi.fn(),
  readRepoReadme: vi.fn(),
  refreshMeta: vi.fn(),
}));

// Avoid disk writes / fs reads in tests.
vi.mock('../refresh-log', () => ({
  recordRefreshEntry: vi.fn(),
}));

import { listRepos, readRepoReadme, refreshMeta } from '../repo-store';
import { recordRefreshEntry } from '../refresh-log';

const NOW = Date.parse('2026-08-05T12:00:00.000Z');

function daysAgo(now: number, days: number): string {
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
}

function resetEnv(): void {
  delete process.env.CURIO_AUTO_REFRESH;
  delete process.env.CURIO_REFRESH_THRESHOLD_DAYS;
  stopDaemon();
  delete (globalThis as { __curioRefreshScheduler?: unknown }).__curioRefreshScheduler;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetEnv();
});

afterEach(() => {
  resetEnv();
});

describe('shouldRefresh (pure predicate)', () => {
  it('picks rule-1 (fetchedAt) when readme is fine and old', () => {
    const reason = shouldRefresh(
      { slug: 'a/b', fetchedAt: daysAgo(NOW, 10) },
      { sizeBytes: 10_000, truncated: false },
      7,
      NOW,
    );
    expect(reason).toBe('fetchedAt>Nd');
  });

  it('returns null when readme is fresh and over the threshold', () => {
    expect(
      shouldRefresh(
        { slug: 'a/b', fetchedAt: daysAgo(NOW, 3) },
        { sizeBytes: 10_000, truncated: false },
        7,
        NOW,
      ),
    ).toBeNull();
  });

  it('short-circuits on rule 2 when readme is missing', () => {
    expect(
      shouldRefresh(
        { slug: 'a/b', fetchedAt: daysAgo(NOW, 1) },
        { sizeBytes: null, truncated: false },
        7,
        NOW,
      ),
    ).toBe('readme-truncated');
  });

  it('short-circuits on rule 2 when readme is truncated', () => {
    expect(
      shouldRefresh(
        { slug: 'a/b', fetchedAt: daysAgo(NOW, 1) },
        { sizeBytes: 600_000, truncated: true },
        7,
        NOW,
      ),
    ).toBe('readme-truncated');
  });

  it('short-circuits on rule 2 when readme is < 5KB', () => {
    expect(
      shouldRefresh(
        { slug: 'a/b', fetchedAt: daysAgo(NOW, 1) },
        { sizeBytes: 3000, truncated: false },
        7,
        NOW,
      ),
    ).toBe('readme-truncated');
  });

  it('boundary: exactly threshold equals NOT due (strict >)', () => {
    expect(
      shouldRefresh(
        { slug: 'a/b', fetchedAt: daysAgo(NOW, 7) },
        { sizeBytes: 10_000, truncated: false },
        7,
        NOW,
      ),
    ).toBeNull();
  });
});

describe('pickRefreshTargets (pure selector)', () => {
  const repos = [
    { slug: 'old/a', fetchedAt: daysAgo(NOW, 30) },
    { slug: 'old/b', fetchedAt: daysAgo(NOW, 14) },
    { slug: 'young/c', fetchedAt: daysAgo(NOW, 1) },
    { slug: 'old/c', fetchedAt: daysAgo(NOW, 20) },
  ];

  it('picks candidates up to limit, sorted oldest first', () => {
    const out = pickRefreshTargets(
      repos,
      Object.fromEntries(
        repos.map((r) => [r.slug, { sizeBytes: 10_000, truncated: false }]),
      ),
      5,
      7,
      NOW,
    );
    expect(out.map((t) => t.slug)).toEqual(['old/a', 'old/c', 'old/b']);
  });

  it('caps at limit when more than limit candidates are due', () => {
    const out = pickRefreshTargets(
      repos,
      Object.fromEntries(
        repos.map((r) => [r.slug, { sizeBytes: 10_000, truncated: false }]),
      ),
      2,
      7,
      NOW,
    );
    expect(out).toHaveLength(2);
    expect(out.map((t) => t.slug)).toEqual(['old/a', 'old/c']);
  });

  it('returns empty when no candidates are due', () => {
    expect(
      pickRefreshTargets(
        [{ slug: 'young/a', fetchedAt: daysAgo(NOW, 1) }],
        { 'young/a': { sizeBytes: 10_000, truncated: false } },
        5,
        7,
        NOW,
      ),
    ).toEqual([]);
  });

  it('treats missing readmeMeta as rule 2 candidate', () => {
    const out = pickRefreshTargets(
      [{ slug: 'a/b', fetchedAt: daysAgo(NOW, 0) }],
      {},
      5,
      7,
      NOW,
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.reason).toBe('readme-truncated');
  });

  it('boundary cases: 0 / 1 / 5 / 6+ stale repos', () => {
    expect(pickRefreshTargets([], {}, 5, 7, NOW)).toEqual([]);
    expect(
      pickRefreshTargets(
        [{ slug: 'a/b', fetchedAt: daysAgo(NOW, 8) }],
        { 'a/b': { sizeBytes: 10_000, truncated: false } },
        5,
        7,
        NOW,
      ),
    ).toHaveLength(1);
    const six = Array.from({ length: 6 }, (_, i) => ({
      slug: `r/${i}`,
      fetchedAt: daysAgo(NOW, 10 + i),
    }));
    const out6 = pickRefreshTargets(
      six,
      Object.fromEntries(six.map((r) => [r.slug, { sizeBytes: 10_000, truncated: false }])),
      5,
      7,
      NOW,
    );
    expect(out6).toHaveLength(5);
  });
});

describe('readReadmeMetas (concurrent read)', () => {
  it('assembles size + truncated for each slug', async () => {
    vi.mocked(readRepoReadme).mockImplementation(async (slug: string) => {
      if (slug === 'truncated/a') return 'a'.repeat(2000) + '\n<!-- truncated -->\n';
      if (slug === 'tiny/b') return 'hi';
      if (slug === 'ok/c') return 'b'.repeat(8000);
      return null;
    });
    const out = await readReadmeMetas([
      { slug: 'truncated/a' },
      { slug: 'tiny/b' },
      { slug: 'ok/c' },
      { slug: 'missing/d' },
    ]);
    expect(out['truncated/a']?.truncated).toBe(true);
    expect(out['tiny/b']?.sizeBytes).toBe(2);
    expect((out['ok/c']?.sizeBytes ?? 0) >= 8000).toBe(true);
    expect(out['missing/d']?.sizeBytes).toBeNull();
  });
});

describe('environment helpers', () => {
  it('readThresholdDays defaults to 7', () => {
    expect(readThresholdDays()).toBe(7);
  });
  it('readThresholdDays honors env override', () => {
    process.env.CURIO_REFRESH_THRESHOLD_DAYS = '14';
    expect(readThresholdDays()).toBe(14);
  });
  it('readThresholdDays ignores bogus env values', () => {
    process.env.CURIO_REFRESH_THRESHOLD_DAYS = 'banana';
    expect(readThresholdDays()).toBe(7);
  });
  it('readPerRunLimit defaults to 5', () => {
    expect(readPerRunLimit()).toBe(5);
  });
  it('isAutoRefreshEnabled defaults to true', () => {
    expect(isAutoRefreshEnabled()).toBe(true);
  });
  it('isAutoRefreshEnabled honors off/false/0', () => {
    process.env.CURIO_AUTO_REFRESH = 'off';
    expect(isAutoRefreshEnabled()).toBe(false);
    process.env.CURIO_AUTO_REFRESH = 'false';
    expect(isAutoRefreshEnabled()).toBe(false);
    process.env.CURIO_AUTO_REFRESH = '0';
    expect(isAutoRefreshEnabled()).toBe(false);
  });
});

describe('runOnce (integration with repo-store mocks)', () => {
  it('picks + refreshes + logs each repo; returns counts', async () => {
    vi.mocked(listRepos).mockResolvedValue([
      { slug: 'old/a', fetchedAt: daysAgo(NOW, 30) },
      { slug: 'old/b', fetchedAt: daysAgo(NOW, 14) },
      { slug: 'young/c', fetchedAt: daysAgo(NOW, 1) },
    ] as never);
    vi.mocked(readRepoReadme).mockResolvedValue('b'.repeat(8000));
    vi.mocked(refreshMeta).mockResolvedValue({ changed: false, meta: {} as never });

    const result = await runOnce({ thresholdDays: 7, limit: 5, nowMs: NOW });
    expect(result.attempted).toBe(2);
    expect(result.ok).toBe(2);
    expect(result.failed).toBe(0);
    expect(refreshMeta).toHaveBeenCalledTimes(2);
    expect(recordRefreshEntry).toHaveBeenCalledTimes(2);
    expect(
      (vi.mocked(recordRefreshEntry).mock.calls[0]![0] as { trigger: string })
        .trigger,
    ).toBe('daemon');
  });

  it('records failures with friendly message and continues the batch', async () => {
    vi.mocked(listRepos).mockResolvedValue([
      { slug: 'old/a', fetchedAt: daysAgo(NOW, 30) },
      { slug: 'old/b', fetchedAt: daysAgo(NOW, 14) },
    ] as never);
    vi.mocked(readRepoReadme).mockResolvedValue('b'.repeat(8000));
    vi.mocked(refreshMeta)
      .mockRejectedValueOnce(new Error('rate limited'))
      .mockResolvedValueOnce({ changed: false, meta: {} as never });

    const result = await runOnce({ thresholdDays: 7, limit: 5, nowMs: NOW });
    expect(result.attempted).toBe(2);
    expect(result.ok).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors[0]?.slug).toBe('old/a');
    expect(result.errors[0]?.error).toBe('rate limited');
  });

  it('tags trigger = admin when called from admin code path', async () => {
    vi.mocked(listRepos).mockResolvedValue([
      { slug: 'old/a', fetchedAt: daysAgo(NOW, 30) },
    ] as never);
    vi.mocked(readRepoReadme).mockResolvedValue('b'.repeat(8000));
    vi.mocked(refreshMeta).mockResolvedValue({ changed: false, meta: {} as never });
    const result = await runOnce({ trigger: 'admin', nowMs: NOW });
    expect(result.trigger).toBe('admin');
  });
});

describe('daemon singleton lifecycle', () => {
  it('startDaemon is idempotent — second call returns same state', () => {
    const a = startDaemon();
    const b = startDaemon();
    expect(a).toBe(b);
    expect(a.enabled).toBe(true);
  });

  it('startDaemon respects CURIO_AUTO_REFRESH=off and skips timer registration', () => {
    process.env.CURIO_AUTO_REFRESH = 'off';
    const state = startDaemon();
    expect(state.enabled).toBe(false);
    expect(state.timerHandle).toBeNull();
  });

  it('stopDaemon clears the timer handle and disables further runs', () => {
    const state = startDaemon();
    expect(state.enabled).toBe(true);
    stopDaemon();
    expect(state.enabled).toBe(false);
    expect(state.nextRunAt).toBeNull();
  });

  it('getStatus returns the singleton snapshot', () => {
    startDaemon();
    const s = getStatus();
    expect(s.enabled).toBe(true);
    expect(s.nextRunAt === null || typeof s.nextRunAt === 'string').toBe(true);
  });

  it('setEnabled(false) clears timer; setEnabled(true) re-schedules', () => {
    const state = startDaemon();
    setEnabled(false);
    expect(state.enabled).toBe(false);
    expect(state.timerHandle).toBeNull();
    setEnabled(true);
    expect(state.enabled).toBe(true);
  });
});

describe('computeNextDelayMs', () => {
  it('returns 0 when no nextRunAt set', () => {
    expect(computeNextDelayMs(NOW)).toBe(0);
  });

  it('returns positive delay when next run is in the future', () => {
    startDaemon();
    expect(computeNextDelayMs(Date.now())).toBeGreaterThan(0);
  });

  it('returns 0 (clamped) when the stored nextRunAt is in the past', () => {
    startDaemon();
    const state = (globalThis as { __curioRefreshScheduler?: { nextRunAt: string | null } })
      .__curioRefreshScheduler!;
    state.nextRunAt = new Date(Date.now() - 5000).toISOString();
    expect(computeNextDelayMs(Date.now())).toBe(0);
  });
});

describe('readmeHasTruncatedMarker', () => {
  it('returns true for content containing the marker', () => {
    expect(readmeHasTruncatedMarker('x'.repeat(200) + '\n<!-- truncated -->\n')).toBe(true);
  });
  it('returns false for clean readmes', () => {
    expect(readmeHasTruncatedMarker('# Hello\n\nfoo bar baz')).toBe(false);
  });
  it('returns false for null/empty', () => {
    expect(readmeHasTruncatedMarker(null)).toBe(false);
    expect(readmeHasTruncatedMarker('')).toBe(false);
  });
});
