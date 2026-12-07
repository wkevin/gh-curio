import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setUserRoot } from '../path';
import { appendAudit, readAudit, recordAudit, readAuditPage } from '../audit-log';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'curio-audit-'));
  setUserRoot(dir);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('appendAudit / readAudit', () => {
  it('returns [] when the log does not exist', async () => {
    expect(await readAudit()).toEqual([]);
  });

  it('appends and reads back newest-first', async () => {
    await appendAudit({ ts: '2026-07-01T00:00:00.000Z', action: 'addRepo', slug: 'a/b', result: 'ok' });
    await appendAudit({ ts: '2026-07-02T00:00:00.000Z', action: 'deleteRepo', slug: 'a/b', result: 'ok' });
    const recs = await readAudit();
    expect(recs.map((r) => r.action)).toEqual(['deleteRepo', 'addRepo']);
  });

  it('filters by action', async () => {
    await appendAudit({ ts: '2026-07-01T00:00:00.000Z', action: 'addRepo', slug: 'a/b', result: 'ok' });
    await appendAudit({ ts: '2026-07-02T00:00:00.000Z', action: 'deleteRepo', slug: 'a/b', result: 'ok' });
    const recs = await readAudit({ action: 'deleteRepo' });
    expect(recs).toHaveLength(1);
    expect(recs[0]!.action).toBe('deleteRepo');
  });

  it('filters by a set of actions, and limit counts matching records', async () => {
    // 6 addRepo interleaved with 6 updateRepoTags; the newest 6 raw records
    // hold only 2 addRepo, so a limit applied before the filter would miss.
    for (let i = 0; i < 6; i++) {
      await appendAudit({ ts: `2026-07-0${i + 1}T00:00:00.000Z`, action: 'addRepo', slug: `r/${i}`, result: 'ok' });
      await appendAudit({ ts: `2026-07-0${i + 1}T00:00:01.000Z`, action: 'updateRepoTags', slug: `r/${i}`, result: 'ok' });
    }

    const recs = await readAudit({ actions: ['addRepo'], limit: 4 });
    expect(recs.map((r) => r.slug)).toEqual(['r/5', 'r/4', 'r/3', 'r/2']);
    expect(recs.every((r) => r.action === 'addRepo')).toBe(true);

    const both = await readAudit({ actions: ['addRepo', 'updateRepoTags'], limit: 3 });
    expect(both.map((r) => r.action)).toEqual(['updateRepoTags', 'addRepo', 'updateRepoTags']);

    // An empty set matches nothing (the feed's "no actions configured" case).
    expect(await readAudit({ actions: [] })).toEqual([]);
  });

  it('filters by slug', async () => {
    await appendAudit({ ts: '2026-07-01T00:00:00.000Z', action: 'addRepo', slug: 'a/b', result: 'ok' });
    await appendAudit({ ts: '2026-07-02T00:00:00.000Z', action: 'addRepo', slug: 'c/d', result: 'ok' });
    const recs = await readAudit({ slug: 'c/d' });
    expect(recs).toHaveLength(1);
    expect(recs[0]!.slug).toBe('c/d');
  });

  it('respects the limit (newest first)', async () => {
    for (let i = 0; i < 10; i++) {
      await appendAudit({ ts: `2026-07-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`, action: 'addRepo', slug: `r/${i}`, result: 'ok' });
    }
    const recs = await readAudit({ limit: 3 });
    expect(recs).toHaveLength(3);
    // Newest three: indices 9, 8, 7.
    expect(recs.map((r) => r.slug)).toEqual(['r/9', 'r/8', 'r/7']);
  });

  it('skips torn / malformed lines', async () => {
    const file = path.join(dir, '.audit-log.jsonl');
    await fs.writeFile(
      file,
      `{"ts":"2026-07-01T00:00:00.000Z","action":"addRepo","slug":"a/b","result":"ok"}\n` +
        `{ this is not valid json\n` +
        `{"ts":"2026-07-03T00:00:00.000Z","action":"deleteRepo","slug":"a/b","result":"ok"}\n`,
      'utf8',
    );
    const recs = await readAudit();
    expect(recs.map((r) => r.action)).toEqual(['deleteRepo', 'addRepo']);
  });

  it('recordAudit stamps ts and defaults result to ok', async () => {
    recordAudit('updateRepoTags', { slug: 'x/y', fields: ['tags'] });
    // recordAudit is fire-and-forget; give the microtask a tick to flush.
    await new Promise((r) => setTimeout(r, 20));
    const recs = await readAudit();
    expect(recs).toHaveLength(1);
    expect(recs[0]!.action).toBe('updateRepoTags');
    expect(recs[0]!.result).toBe('ok');
    expect(typeof recs[0]!.ts).toBe('string');
  });
});

describe('readAuditPage (UC-09-05 优化升级)', () => {
  async function seed(n: number) {
    for (let i = 0; i < n; i++) {
      // ts ascending so newest-first ordering is deterministic.
      await appendAudit({
        ts: `2026-07-${String((i % 27) + 1).padStart(2, '0')}T00:00:${String(i % 60).padStart(2, '0')}.000Z`,
        action: 'addRepo',
        slug: `owner/repo-${String(i).padStart(3, '0')}`,
        result: 'ok',
      });
    }
  }

  it('returns total, pages, clamped page and the right slice', async () => {
    await seed(120);
    const p1 = await readAuditPage({ page: 1, size: 50 });
    expect(p1.total).toBe(120);
    expect(p1.pages).toBe(3);
    expect(p1.page).toBe(1);
    expect(p1.records).toHaveLength(50);

    const p3 = await readAuditPage({ page: 3, size: 50 });
    expect(p3.records).toHaveLength(20); // 120 - 100

    // No overlap between page 1 and page 2.
    const p2 = await readAuditPage({ page: 2, size: 50 });
    const ids1 = new Set(p1.records.map((r) => r.slug));
    expect(p2.records.some((r) => ids1.has(r.slug))).toBe(false);
  });

  it('clamps an out-of-range page to the last page (not empty)', async () => {
    await seed(30);
    const res = await readAuditPage({ page: 999, size: 50 });
    expect(res.page).toBe(1); // only 1 page for 30 records @ size 50
    expect(res.records).toHaveLength(30);
  });

  it('clamps size into 1..200 and applies filters', async () => {
    await seed(10);
    await appendAudit({ ts: '2026-07-28T00:00:00.000Z', action: 'deleteRepo', slug: 'z/z', result: 'ok' });
    const res = await readAuditPage({ action: 'deleteRepo', page: 1, size: 0 });
    expect(res.total).toBe(1);
    expect(res.size).toBe(1); // clamped up from 0
    expect(res.records[0]!.action).toBe('deleteRepo');
  });

  it('empty log → one empty page', async () => {
    const res = await readAuditPage({ page: 1, size: 50 });
    expect(res).toMatchObject({ total: 0, pages: 1, page: 1 });
    expect(res.records).toEqual([]);
  });
});
