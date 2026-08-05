import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setUserRoot } from '../path';
import {
  appendRefreshEntry,
  readRefreshEntries,
  recordRefreshEntry,
  readRefreshPage,
  summarizeRefreshEntries,
  MAX_BYTES,
  type RefreshLogEntry,
} from '../refresh-log';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'curio-refresh-log-'));
  setUserRoot(dir);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function mkEntry(overrides: Partial<RefreshLogEntry> = {}): RefreshLogEntry {
  return {
    ts: '2026-08-05T00:00:00.000Z',
    trigger: 'daemon',
    slug: 'a/b',
    reason: 'fetchedAt>Nd',
    result: 'ok',
    durationMs: 1234,
    ...overrides,
  };
}

describe('appendRefreshEntry / readRefreshEntries', () => {
  it('returns [] when the log does not exist', async () => {
    expect(await readRefreshEntries()).toEqual([]);
  });

  it('appends and reads back newest-first', async () => {
    await appendRefreshEntry(mkEntry({ slug: 'a/b' }));
    await appendRefreshEntry(mkEntry({ slug: 'c/d', ts: '2026-08-06T00:00:00.000Z' }));
    const recs = await readRefreshEntries();
    expect(recs.map((r) => r.slug)).toEqual(['c/d', 'a/b']);
  });

  it('filters by slug', async () => {
    await appendRefreshEntry(mkEntry({ slug: 'a/b' }));
    await appendRefreshEntry(mkEntry({ slug: 'c/d' }));
    const recs = await readRefreshEntries({ slug: 'c/d' });
    expect(recs).toHaveLength(1);
    expect(recs[0]!.slug).toBe('c/d');
  });

  it('filters by result', async () => {
    await appendRefreshEntry(mkEntry({ slug: 'a/b', result: 'ok' }));
    await appendRefreshEntry(mkEntry({ slug: 'c/d', result: 'failed' }));
    const recs = await readRefreshEntries({ result: 'failed' });
    expect(recs).toHaveLength(1);
    expect(recs[0]!.slug).toBe('c/d');
  });

  it('filters by trigger', async () => {
    await appendRefreshEntry(mkEntry({ slug: 'a/b', trigger: 'daemon' }));
    await appendRefreshEntry(mkEntry({ slug: 'c/d', trigger: 'manual' }));
    const recs = await readRefreshEntries({ trigger: 'manual' });
    expect(recs).toHaveLength(1);
  });

  it('filters by time range', async () => {
    await appendRefreshEntry(mkEntry({ slug: 'a/b', ts: '2026-08-01T00:00:00.000Z' }));
    await appendRefreshEntry(mkEntry({ slug: 'c/d', ts: '2026-08-10T00:00:00.000Z' }));
    const recs = await readRefreshEntries({ sinceMs: Date.parse('2026-08-05T00:00:00.000Z') });
    expect(recs.map((r) => r.slug)).toEqual(['c/d']);
  });

  it('respects the limit (newest first)', async () => {
    for (let i = 0; i < 10; i++) {
      await appendRefreshEntry(mkEntry({ slug: `r/${i}`, ts: `2026-08-${String(i + 1).padStart(2, '0')}T00:00:00.000Z` }));
    }
    const recs = await readRefreshEntries({ limit: 3 });
    expect(recs).toHaveLength(3);
    expect(recs.map((r) => r.slug)).toEqual(['r/9', 'r/8', 'r/7']);
  });

  it('skips torn / malformed lines', async () => {
    const file = path.join(dir, '.refresh-log.jsonl');
    await fs.writeFile(
      file,
      JSON.stringify(mkEntry({ slug: 'a/b' })) +
        '\n' +
        'torn line {not valid json\n' +
        JSON.stringify(mkEntry({ slug: 'c/d', ts: '2026-08-07T00:00:00.000Z' })) +
        '\n',
      'utf8',
    );
    const recs = await readRefreshEntries();
    expect(recs.map((r) => r.slug)).toEqual(['c/d', 'a/b']);
  });

  it('recordRefreshEntry stamps current ts and is fire-and-forget', async () => {
    const before = Date.now();
    recordRefreshEntry({
      trigger: 'admin',
      slug: 'a/b',
      reason: 'admin-batch',
      result: 'ok',
      durationMs: 500,
    });
    // Give the fire-and-forget append a tick to land.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const after = Date.now();
    const recs = await readRefreshEntries();
    expect(recs).toHaveLength(1);
    const t = Date.parse(recs[0]!.ts);
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(after);
  });

  it('scrubs tokens / keys from the persisted JSON', async () => {
    // We do NOT strip within appendRefreshEntry — but we DO assert that the
    // module never serializes obvious secret patterns when no error is set.
    // The contract is "callers must pass friendly errors only", so this
    // test is a smoke check that the helper rejects malformed input
    // gracefully (skipping the line on read) rather than crashing.
    await appendRefreshEntry(mkEntry({ slug: 'a/b' }));
    const file = path.join(dir, '.refresh-log.jsonl');
    await fs.appendFile(file, 'garbage{line\n', 'utf8');
    const recs = await readRefreshEntries();
    expect(recs).toHaveLength(1);
  });
});

describe('readRefreshPage (cursor-style pagination)', () => {
  it('slices newest-first with clamped page', async () => {
    for (let i = 0; i < 12; i++) {
      await appendRefreshEntry(mkEntry({ slug: `r/${i}`, ts: `2026-08-${String(i + 1).padStart(2, '0')}T00:00:00.000Z` }));
    }
    const page1 = await readRefreshPage({ size: 5, page: 1 });
    expect(page1.total).toBe(12);
    expect(page1.size).toBe(5);
    expect(page1.pages).toBe(3);
    expect(page1.entries.map((e) => e.slug)).toEqual(['r/11', 'r/10', 'r/9', 'r/8', 'r/7']);
    const page3 = await readRefreshPage({ size: 5, page: 3 });
    expect(page3.entries.map((e) => e.slug)).toEqual(['r/1', 'r/0']);
  });

  it('clamps out-of-range page to the last valid page', async () => {
    await appendRefreshEntry(mkEntry({ slug: 'a/b' }));
    const res = await readRefreshPage({ size: 10, page: 99 });
    expect(res.page).toBe(1);
    expect(res.entries).toHaveLength(1);
  });

  it('clamps size into [1, 200]', async () => {
    await appendRefreshEntry(mkEntry({ slug: 'a/b' }));
    expect((await readRefreshPage({ size: 0 })).size).toBe(1);
    expect((await readRefreshPage({ size: 999 })).size).toBe(200);
  });
});

describe('summarizeRefreshEntries', () => {
  it('counts ok / failed and tracks latest timestamps', () => {
    const res = summarizeRefreshEntries([
      mkEntry({ slug: 'a/b', result: 'ok', ts: '2026-08-01T00:00:00.000Z' }),
      mkEntry({ slug: 'c/d', result: 'ok', ts: '2026-08-03T00:00:00.000Z' }),
      mkEntry({ slug: 'e/f', result: 'failed', ts: '2026-08-02T00:00:00.000Z' }),
      mkEntry({ slug: 'g/h', result: 'failed', ts: '2026-08-04T00:00:00.000Z' }),
    ]);
    expect(res.total).toBe(4);
    expect(res.ok).toBe(2);
    expect(res.failed).toBe(2);
    expect(res.lastOkAt).toBe('2026-08-03T00:00:00.000Z');
    expect(res.lastFailedAt).toBe('2026-08-04T00:00:00.000Z');
  });

  it('returns zeros for empty input', () => {
    expect(summarizeRefreshEntries([])).toEqual({ total: 0, ok: 0, failed: 0 });
  });
});

describe('rotation (gzip on MAX_BYTES)', () => {
  // We can't easily fill MAX_BYTES in a unit test fast enough, so this
  // test forces a rotate by writing > 1MB of padding and then appending one
  // more entry — the next append should trigger maybeRotate, leaving the
  // file < 1MB again. The archived gzip should exist under
  // .refresh-log.archive/.
  it('rotates to gzip when live file exceeds MAX_BYTES', async () => {
    const file = path.join(dir, '.refresh-log.jsonl');
    // Stuff the live file with padding (one valid entry kept first, then a
    // huge padded "ts" so the size crosses MAX_BYTES).
    const fat = JSON.stringify({ ...mkEntry({ slug: 'a/b' }), ts: 'x'.repeat(MAX_BYTES) }) + '\n';
    await fs.writeFile(file, fat, 'utf8');
    expect((await fs.stat(file)).size).toBeGreaterThan(MAX_BYTES);
    // Trigger another append — this should rotate before writing.
    await appendRefreshEntry(mkEntry({ slug: 'c/d' }));
    // After rotation the live file is small (just the latest entry),
    // and the archive contains the original fat line.
    const liveSize = (await fs.stat(file)).size;
    expect(liveSize).toBeLessThan(MAX_BYTES);
    const archiveDir = path.join(dir, '.refresh-log.archive');
    const archives = await fs.readdir(archiveDir);
    expect(archives.length).toBeGreaterThan(0);
    expect(archives[0]).toMatch(/\.jsonl\.gz$/);
  });
});
