import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir, homedir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  cacheHitRate,
  currentMonth,
  getMonthlySummary,
  getRecentMonthlySummaries,
  readStats,
  recordUsage,
} from '../llm-stats';
import { setUserRoot } from '../path';
import type { LlmUsage } from '../llm-provider';

/**
 * Tests for the on-disk LLM usage accounting (`lib/llm-stats.ts`).
 *
 * We point `USER_ROOT` at a fresh tmp dir per test so the stats file is
 * isolated. Each test owns its own dir + cleanup; we never depend on
 * leftover state.
 */

let userRoot: string;
let prevKey: string | undefined;

beforeEach(async () => {
  userRoot = path.join(
    tmpdir(),
    `llm-stats-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(userRoot, { recursive: true });
  prevKey = process.env.CURIO_USER_DIR;
  process.env.CURIO_USER_DIR = userRoot;
  setUserRoot(userRoot);
});

afterEach(async () => {
  await fs.rm(userRoot, { recursive: true, force: true });
  if (prevKey === undefined) {
    delete process.env.CURIO_USER_DIR;
    setUserRoot(path.join(homedir(), '.gh-curio'));
  } else {
    process.env.CURIO_USER_DIR = prevKey;
    setUserRoot(prevKey);
  }
});

describe('currentMonth', () => {
  it('returns YYYY-MM in UTC', () => {
    expect(currentMonth(new Date('2026-07-03T01:23:45Z'))).toBe('2026-07');
    expect(currentMonth(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01');
    expect(currentMonth(new Date('2026-12-31T23:59:59Z'))).toBe('2026-12');
  });

  it('zero-pads single-digit months', () => {
    expect(currentMonth(new Date('2026-03-15T12:00:00Z'))).toBe('2026-03');
  });
});

describe('cacheHitRate', () => {
  it('returns cacheRead / (cacheRead + input) for a normal bucket', () => {
    expect(cacheHitRate({ inputTokens: 100, cacheReadTokens: 50 })).toBeCloseTo(50 / 150, 10);
  });

  it('returns 0 when there are no input tokens at all', () => {
    expect(cacheHitRate({ inputTokens: 0, cacheReadTokens: 0 })).toBe(0);
  });

  it('returns 1 when every input token came from cache', () => {
    expect(cacheHitRate({ inputTokens: 0, cacheReadTokens: 200 })).toBe(1);
  });

  it('returns 0 when only raw input exists (no cache yet)', () => {
    expect(cacheHitRate({ inputTokens: 500, cacheReadTokens: 0 })).toBe(0);
  });

  it('returns 0 for negative denominator (defensive — never expected from valid data)', () => {
    expect(cacheHitRate({ inputTokens: -10, cacheReadTokens: 5 })).toBe(0);
  });
});

describe('readStats', () => {
  it('returns an empty record when the file is missing', async () => {
    const stats = await readStats();
    expect(stats).toEqual({ months: {} });
  });

  it('returns an empty record when the file is corrupt JSON', async () => {
    const file = path.join(userRoot, '.llm-stats.json');
    await fs.writeFile(file, '{ this is not json', 'utf8');
    const stats = await readStats();
    expect(stats).toEqual({ months: {} });
  });

  it('returns an empty record when the file is valid JSON but the wrong shape', async () => {
    const file = path.join(userRoot, '.llm-stats.json');
    await fs.writeFile(file, JSON.stringify([1, 2, 3]), 'utf8');
    const stats = await readStats();
    expect(stats).toEqual({ months: {} });
  });

  it('drops malformed month buckets but keeps valid ones', async () => {
    const file = path.join(userRoot, '.llm-stats.json');
    await fs.writeFile(
      file,
      JSON.stringify({
        months: {
          '2026-07': { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, callCount: 3 },
          '2026-08': 'not a bucket',
          '2026-09': null,
        },
      }),
      'utf8',
    );
    const stats = await readStats();
    expect(Object.keys(stats.months).sort()).toEqual(['2026-07']);
    expect(stats.months['2026-07'].inputTokens).toBe(100);
  });

  it('coerces non-numeric fields to 0 (best-effort tolerance)', async () => {
    const file = path.join(userRoot, '.llm-stats.json');
    await fs.writeFile(
      file,
      JSON.stringify({
        months: {
          '2026-07': { inputTokens: 'NaN-text', outputTokens: 50, cacheReadTokens: -1, cacheWriteTokens: 0, callCount: 'three' },
        },
      }),
      'utf8',
    );
    const stats = await readStats();
    // negative cacheRead stays as-is (we only check finiteness, not sign).
    expect(stats.months['2026-07'].inputTokens).toBe(0);
    expect(stats.months['2026-07'].outputTokens).toBe(50);
    expect(stats.months['2026-07'].callCount).toBe(0);
  });
});

describe('recordUsage', () => {
  it('writes a fresh bucket when the file does not exist', async () => {
    await recordUsage('anthropic:claude-haiku-4-5', {
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 30,
      cacheWriteTokens: 0,
    });
    const stats = await readStats();
    const month = currentMonth();
    expect(stats.months[month]).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 30,
      cacheWriteTokens: 0,
      callCount: 1,
    });
  });

  it('accumulates tokens across multiple calls in the same month', async () => {
    const usage1: LlmUsage = { inputTokens: 100, outputTokens: 50, cacheReadTokens: 30, cacheWriteTokens: 0 };
    const usage2: LlmUsage = { inputTokens: 200, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 100 };
    await recordUsage('anthropic:claude-haiku-4-5', usage1);
    await recordUsage('anthropic:claude-haiku-4-5', usage2);
    const stats = await readStats();
    const month = currentMonth();
    expect(stats.months[month]).toEqual({
      inputTokens: 300,
      outputTokens: 130,
      cacheReadTokens: 30,
      cacheWriteTokens: 100,
      callCount: 2,
    });
  });

  it('survives concurrent calls without losing increments', async () => {
    // 10 parallel records — if the lock is broken, last-writer-wins and
    // callCount would be < 10. With the lock we should see exactly 10
    // and full token sums. We keep the batch small (≤ 10) so it fits
    // inside `withFileLock`'s 5s default timeout window.
    const calls = Array.from({ length: 10 }, (_, i) => i + 1);
    await Promise.all(
      calls.map((i) =>
        recordUsage('anthropic:claude-haiku-4-5', {
          inputTokens: i,
          outputTokens: i,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        }),
      ),
    );
    const stats = await readStats();
    const month = currentMonth();
    expect(stats.months[month].callCount).toBe(10);
    // Sum 1..10 = 55.
    expect(stats.months[month].inputTokens).toBe(55);
    expect(stats.months[month].outputTokens).toBe(55);
  }, 15_000);

  it('does not leave a stray .tmp file on the happy path', async () => {
    await recordUsage('anthropic:claude-haiku-4-5', {
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    const entries = await fs.readdir(userRoot);
    const stray = entries.filter((e) => e.includes('.tmp-'));
    expect(stray).toEqual([]);
  });

  it('is best-effort: an unreadable file does not throw out to the caller', async () => {
    // Make the directory unwriteable by replacing it with a file of the
    // same name. readStats will fail to read it (since it's a file, not a
    // dir), and writeStatsAtomic will fail to mkdir — recordUsage must
    // still resolve cleanly.
    await fs.rm(userRoot, { recursive: true, force: true });
    await fs.writeFile(userRoot, 'not a directory', 'utf8');
    await expect(
      recordUsage('anthropic:claude-haiku-4-5', {
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).resolves.toBeUndefined();
    // Restore for cleanup.
    await fs.rm(userRoot, { recursive: true, force: true });
    await fs.mkdir(userRoot, { recursive: true });
  });
});

describe('getMonthlySummary', () => {
  it('returns a zero-filled summary for a month with no recorded calls', async () => {
    const summary = await getMonthlySummary('2099-01');
    expect(summary).toEqual({
      month: '2099-01',
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      callCount: 0,
      cacheHitRate: 0,
    });
  });

  it('derives cacheHitRate from the stored counters', async () => {
    await recordUsage('anthropic:claude-haiku-4-5', {
      inputTokens: 80,
      outputTokens: 20,
      cacheReadTokens: 20,
      cacheWriteTokens: 0,
    });
    const month = currentMonth();
    const summary = await getMonthlySummary(month);
    expect(summary.cacheHitRate).toBeCloseTo(20 / 100, 10);
  });
});

describe('getRecentMonthlySummaries', () => {
  it('emits one row per requested month, oldest-first, with zero-fill for empty months', async () => {
    // Record only this month so the previous two months come back zeroed.
    await recordUsage('anthropic:claude-haiku-4-5', {
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    const recent = await getRecentMonthlySummaries(3);
    expect(recent).toHaveLength(3);
    const month = currentMonth();
    // Oldest-first, so the last entry is the current month.
    expect(recent[2].month).toBe(month);
    expect(recent[2].inputTokens).toBe(10);
    expect(recent[0].inputTokens).toBe(0);
    expect(recent[1].inputTokens).toBe(0);
  });

  it('returns an empty array when n <= 0', async () => {
    expect(await getRecentMonthlySummaries(0)).toEqual([]);
    expect(await getRecentMonthlySummaries(-5)).toEqual([]);
  });
});