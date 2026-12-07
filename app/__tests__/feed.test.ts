// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GET } from '../feed.xml/route';
import { clearConfigCache } from '@/lib/config';
import { appendAudit } from '@/lib/audit-log';
import { setRoot, setUserRoot, rssCachePath } from '@/lib/path';

let userDir: string;
let originalCwd: string;

beforeEach(async () => {
  originalCwd = process.cwd();
  userDir = await fs.mkdtemp(path.join(os.tmpdir(), 'curio-rss-route-'));
  setRoot(originalCwd);
  setUserRoot(userDir);
  // Make sure no leftover cache from prior runs pollutes the assertions.
  try { await fs.rm(rssCachePath(), { force: true }); } catch { /* ignore */ }
  clearConfigCache();
});

afterEach(async () => {
  await fs.rm(userDir, { recursive: true, force: true });
  clearConfigCache();
});

function makeReq(): Request {
  return new Request('http://localhost:3636/feed.xml', { method: 'GET' });
}

describe('GET /feed.xml', () => {
  it('returns valid RSS 2.0 XML with the default addRepo action filter', async () => {
    await appendAudit({
      ts: '2026-08-15T12:00:00.000Z',
      action: 'addRepo',
      slug: 'a/b',
      result: 'ok',
    });
    await appendAudit({
      ts: '2026-08-15T12:01:00.000Z',
      action: 'deleteRepo', // default config filters this out
      slug: 'a/b',
      result: 'ok',
    });

    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/rss+xml; charset=utf-8');
    const body = await res.text();
    expect(body).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(body).toContain('<rss version="2.0">');
    expect(body).toContain('[addRepo] a/b');
    expect(body).not.toContain('[deleteRepo]');
  });

  it('returns empty channel (200, valid XML) when audit log is empty', async () => {
    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('<rss version="2.0">');
    expect(body).toContain('</rss>');
    // No <item>…</item> populated — only the empty `<item></item>` placeholder.
    expect(body).not.toContain('[addRepo]');
  });

  it('writes the response to disk cache for subsequent hits', async () => {
    await appendAudit({
      ts: '2026-08-15T12:00:00.000Z',
      action: 'addRepo',
      slug: 'foo/bar',
      result: 'ok',
    });
    const res1 = await GET(makeReq());
    expect(res1.status).toBe(200);

    const cacheFile = rssCachePath();
    const onDisk = await fs.readFile(cacheFile, 'utf8');
    expect(onDisk).toContain('[addRepo] foo/bar');

    // Mutate the audit log + clear the in-process cache so the next read
    // would surface a NEW record — but our cache should still serve the
    // previous body (within max-age=60).
    await appendAudit({
      ts: '2026-08-15T12:30:00.000Z',
      action: 'addRepo',
      slug: 'baz/qux',
      result: 'ok',
    });

    const res2 = await GET(makeReq());
    const body2 = await res2.text();
    expect(body2).toContain('[addRepo] foo/bar');
    expect(body2).not.toContain('[addRepo] baz/qux');
  });

  it('carries the newest 20 matching records even when other actions dominate the log', async () => {
    // 30 addRepo, each followed by 4 updateRepoTags. The newest 100 raw
    // records would hold only a handful of addRepo — the old
    // "read 100, then filter" window is exactly what this guards against.
    for (let i = 0; i < 30; i++) {
      const ts = `2026-08-15T12:${String(i).padStart(2, '0')}:00.000Z`;
      await appendAudit({ ts, action: 'addRepo', slug: `owner/repo-${i}`, result: 'ok' });
      for (let j = 0; j < 4; j++) {
        await appendAudit({
          ts: `2026-08-15T12:${String(i).padStart(2, '0')}:0${j + 1}.000Z`,
          action: 'updateRepoTags',
          slug: `owner/repo-${i}`,
          result: 'ok',
        });
      }
    }

    const body = await (await GET(makeReq())).text();
    const titles = [...body.matchAll(/<title>\[addRepo\] ([^<]+)<\/title>/g)].map((m) => m[1]);
    expect(titles).toHaveLength(20);
    // Newest first: repo-29 down to repo-10.
    expect(titles[0]).toBe('owner/repo-29');
    expect(titles[19]).toBe('owner/repo-10');
    expect(body).not.toContain('[updateRepoTags]');
  });

  it('handles missing audit log gracefully (no 500)', async () => {
    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('<rss');
    // No items populated, but the channel envelope is intact.
    expect(body).toContain('</channel>');
  });

  it('filters unknown actions and respects action list in user config', async () => {
    // Write a USER_ROOT/config.json that opts into updateRepoTags.
    await fs.writeFile(
      path.join(userDir, 'config.json'),
      JSON.stringify({
        schemaVersion: 1,
        theme: 'system',
        defaultSort: { by: 'fetchedAt', order: 'desc' },
        columnsVisible: ['stars'],
        uiVisibility: {
          canAddRepo: true,
          canDeleteRepo: false,
          canEditRepoTags: true,
          canEditRepoNotes: true,
          canAddTag: false,
          canDeleteTag: false,
          canManageTaxonomy: false,
          canViewTrash: true,
          canEmptyTrash: false,
        },
        rss: { enabled: true, actions: ['updateRepoTags'] },
      }),
    );
    clearConfigCache();
    await appendAudit({
      ts: '2026-08-15T12:00:00.000Z',
      action: 'addRepo',
      slug: 'a/b',
      result: 'ok',
    });
    await appendAudit({
      ts: '2026-08-15T12:01:00.000Z',
      action: 'updateRepoTags',
      slug: 'a/b',
      result: 'ok',
    });
    const body = await (await GET(makeReq())).text();
    expect(body).not.toContain('[addRepo]');
    expect(body).toContain('[updateRepoTags] a/b');
  });
});