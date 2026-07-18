import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setUserRoot } from '../path';
import { appendAudit, readAudit, recordAudit } from '../audit-log';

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
