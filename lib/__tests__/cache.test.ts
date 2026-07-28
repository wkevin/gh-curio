import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  META_TTL_MS,
  fileCacheKey,
  frontmatterToRepoMeta,
  getCachedRepoMeta,
  getCacheDir,
  isMetaFresh,
  readCache,
  writeCache,
} from '../cache';
import type { RepoFrontmatter } from '../frontmatter';
import type { RepoMeta } from '../github';

/**
 * Tests for the on-disk cache layer. The 7-day TTL is the project-wide
 * contract for "don't refetch the same repo from GitHub" (see
 * `github.repo.compare.sh` and `docs/prd.md` §"GitHub 限流"). The tests
 * pin:
 *  - TTL hit: a freshly-written payload is returned and the file stays put.
 *  - Expired passthrough: an old file is treated as a miss AND actively
 *    deleted (so the cache directory doesn't accumulate stale entries).
 *  - Corrupt JSON tolerance: a malformed file is treated as a miss AND
 *    actively deleted, so the next call can re-fetch cleanly.
 *  - `getCachedRepoMeta` end-to-end: frontmatter wins when fresh + has
 *    `readme`; on-disk wins when the frontmatter is stale OR its `readme`
 *    is empty (the pre-M2 gap that this task closes); `null` otherwise.
 */

let cacheDir: string;
let prevCacheDir: string | undefined;

beforeEach(async () => {
  cacheDir = path.join(
    tmpdir(),
    `cache-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(cacheDir, { recursive: true });
  prevCacheDir = process.env.CURIO_CACHE_DIR;
  process.env.CURIO_CACHE_DIR = cacheDir;
});

afterEach(async () => {
  if (prevCacheDir === undefined) {
    delete process.env.CURIO_CACHE_DIR;
  } else {
    process.env.CURIO_CACHE_DIR = prevCacheDir;
  }
  await fs.rm(cacheDir, { recursive: true, force: true });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  isMetaFresh                                                               */
/* ────────────────────────────────────────────────────────────────────────── */

describe('isMetaFresh', () => {
  it('returns false for empty / null / undefined', () => {
    expect(isMetaFresh(undefined)).toBe(false);
    expect(isMetaFresh(null)).toBe(false);
    expect(isMetaFresh('')).toBe(false);
  });

  it('returns false for unparseable timestamps', () => {
    expect(isMetaFresh('not-a-date')).toBe(false);
  });

  it('returns true for a timestamp well within the TTL window', () => {
    const fresh = new Date(Date.now() - 60_000).toISOString(); // 1 min ago
    expect(isMetaFresh(fresh)).toBe(true);
  });

  it('returns false for a timestamp older than the TTL window', () => {
    const stale = new Date(Date.now() - META_TTL_MS - 60_000).toISOString();
    expect(isMetaFresh(stale)).toBe(false);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  getCacheDir / fileCacheKey                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getCacheDir + fileCacheKey', () => {
  it('honors the CURIO_CACHE_DIR override', () => {
    expect(getCacheDir()).toBe(cacheDir);
  });

  it('builds a deterministic owner_name.json path', () => {
    const key = fileCacheKey('facebook', 'react');
    expect(key).toBe(path.join(cacheDir, 'facebook_react.json'));
  });

  it('handles dots and dashes in owner/name (no path traversal)', () => {
    const key = fileCacheKey('vue.js', 'vue-3');
    expect(key).toBe(path.join(cacheDir, 'vue.js_vue-3.json'));
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  readCache / writeCache                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

describe('readCache / writeCache', () => {
  it('returns null on a cache miss (no file)', async () => {
    const key = fileCacheKey('facebook', 'react');
    expect(await readCache<RepoMeta>(key)).toBeNull();
  });

  it('round-trips a freshly-written payload (TTL hit)', async () => {
    const key = fileCacheKey('facebook', 'react');
    const payload: RepoMeta = makeMeta();
    await writeCache(key, payload);

    const got = await readCache<RepoMeta>(key);
    expect(got).toEqual(payload);
  });

  it('returns null on an expired entry AND deletes the stale file', async () => {
    const key = fileCacheKey('facebook', 'react');
    const payload: RepoMeta = makeMeta();
    await writeCache(key, payload);

    // Manually rewrite the envelope with an old `at` so the TTL check
    // fails. This mirrors what would happen on disk after 7 days of
    // wall-clock time, without us having to actually wait.
    const staleEnvelope = { at: Date.now() - META_TTL_MS - 60_000, data: payload };
    await fs.writeFile(key, JSON.stringify(staleEnvelope), 'utf8');

    const got = await readCache<RepoMeta>(key);
    expect(got).toBeNull();

    // The stale file must be gone, not just ignored.
    await expect(fs.access(key)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('returns null on a corrupt JSON file AND deletes it', async () => {
    const key = fileCacheKey('facebook', 'react');
    await fs.writeFile(key, '{ this is not valid JSON ', 'utf8');

    const got = await readCache<RepoMeta>(key);
    expect(got).toBeNull();
    await expect(fs.access(key)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('returns null when the envelope shape is wrong (missing `at`)', async () => {
    const key = fileCacheKey('facebook', 'react');
    await fs.writeFile(key, JSON.stringify({ data: makeMeta() }), 'utf8');

    const got = await readCache<RepoMeta>(key);
    expect(got).toBeNull();
    await expect(fs.access(key)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('returns null when `data` is null or a primitive (not an object)', async () => {
    const key = fileCacheKey('facebook', 'react');
    await fs.writeFile(key, JSON.stringify({ at: Date.now(), data: null }), 'utf8');
    expect(await readCache<RepoMeta>(key)).toBeNull();

    await fs.writeFile(key, JSON.stringify({ at: Date.now(), data: 'string' }), 'utf8');
    expect(await readCache<RepoMeta>(key)).toBeNull();
  });

  it('writeCache creates the cache dir if it does not exist', async () => {
    const nested = path.join(cacheDir, 'a', 'b', 'c');
    const key = path.join(nested, 'facebook_react.json');
    await writeCache(key, makeMeta());
    expect(await readCache<RepoMeta>(key)).not.toBeNull();
  });

  it('prunes empty sub-directories left behind after an expired entry is deleted (IF-02-02)', async () => {
    // Simulate a nested cache entry whose deletion leaves the sub-dirs empty.
    const nested = path.join(cacheDir, 'a', 'b');
    const key = path.join(nested, 'facebook_react.json');
    const staleEnvelope = { at: Date.now() - META_TTL_MS - 60_000, data: makeMeta() };
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(key, JSON.stringify(staleEnvelope), 'utf8');

    expect(await readCache<RepoMeta>(key)).toBeNull();

    // Both the file and the now-empty sub-directories must be gone…
    await expect(fs.access(nested)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.access(path.join(cacheDir, 'a'))).rejects.toMatchObject({ code: 'ENOENT' });
    // …but the cache root itself must survive (writeCache re-creates levels).
    await expect(fs.access(cacheDir)).resolves.toBeUndefined();
  });

  it('does not prune a sub-directory that still has sibling entries', async () => {
    const nested = path.join(cacheDir, 'shared');
    const staleKey = path.join(nested, 'facebook_react.json');
    const freshKey = path.join(nested, 'vercel_next.json');
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(
      staleKey,
      JSON.stringify({ at: Date.now() - META_TTL_MS - 60_000, data: makeMeta() }),
      'utf8',
    );
    await writeCache(freshKey, makeMeta());

    expect(await readCache<RepoMeta>(staleKey)).toBeNull();

    // Stale file gone, but the dir stays because a fresh sibling remains.
    await expect(fs.access(staleKey)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.access(freshKey)).resolves.toBeUndefined();
    await expect(fs.access(nested)).resolves.toBeUndefined();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  getCachedRepoMeta                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getCachedRepoMeta', () => {
  it('returns the frontmatter meta when fresh AND has readme (no disk I/O)', async () => {
    const fm = makeFrontmatter({ readme: '# React\nA library', fetchedAt: nowMinus(60_000) });
    const got = await getCachedRepoMeta('facebook', 'react', fm);
    expect(got).toEqual(frontmatterToRepoMeta(fm));
    // No disk cache file should be created in the fast path.
    await expect(fs.access(fileCacheKey('facebook', 'react'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('falls back to the on-disk cache when the frontmatter has no readme', async () => {
    // Pre-M2 MD file: frontmatter is "fresh" (within TTL) but `readme` is
    // empty because `readme` wasn't persisted until M2. The on-disk JSON
    // cache — written by a previous `runScraper` call — has the real
    // payload and should win.
    const onDisk: RepoMeta = makeMeta({ readme: '# React\nA library', stars: 99_999 });
    const diskKey = fileCacheKey('facebook', 'react');
    await writeCache(diskKey, onDisk);

    const fm = makeFrontmatter({ readme: '', fetchedAt: nowMinus(60_000) });
    const got = await getCachedRepoMeta('facebook', 'react', fm);
    expect(got).toEqual(onDisk);
  });

  it('returns null when frontmatter is fresh-but-empty AND on-disk cache is empty', async () => {
    const fm = makeFrontmatter({ readme: '', fetchedAt: nowMinus(60_000) });
    const got = await getCachedRepoMeta('facebook', 'react', fm);
    expect(got).toBeNull();
  });

  it('returns null when the frontmatter is stale and there is no on-disk hit', async () => {
    const fm = makeFrontmatter({ readme: '# old readme', fetchedAt: nowMinus(META_TTL_MS * 2) });
    const got = await getCachedRepoMeta('facebook', 'react', fm);
    expect(got).toBeNull();
  });

  it('returns the on-disk payload when frontmatter is null', async () => {
    const onDisk: RepoMeta = makeMeta({ readme: '# from disk' });
    await writeCache(fileCacheKey('facebook', 'react'), onDisk);

    const got = await getCachedRepoMeta('facebook', 'react', null);
    expect(got).toEqual(onDisk);
  });

  it('returns null when the on-disk file is corrupt (and the file gets deleted)', async () => {
    const diskKey = fileCacheKey('facebook', 'react');
    await fs.writeFile(diskKey, 'garbage', 'utf8');

    const fm = makeFrontmatter({ readme: '', fetchedAt: nowMinus(60_000) });
    const got = await getCachedRepoMeta('facebook', 'react', fm);
    expect(got).toBeNull();
    await expect(fs.access(diskKey)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

function nowMinus(ms: number): string {
  return new Date(Date.now() - ms).toISOString();
}

function makeMeta(overrides: Partial<RepoMeta> = {}): RepoMeta {
  return {
    title: 'facebook/react',
    description: 'A library for building UIs',
    url: 'https://github.com/facebook/react',
    stars: 230_000,
    forks: 46_000,
    watchers: 6_700,
    openIssues: 1_500,
    language: 'JavaScript',
    languages: { JavaScript: 80_000, TypeScript: 1_200 },
    license: 'MIT',
    createdAt: '2013-05-24T16:15:54Z',
    pushedAt: '2025-06-20T10:00:00Z',
    defaultBranch: 'main',
    topics: ['javascript', 'typescript', 'ui'],
    sizeKB: 102_400,
    readme: '# React\nA library for building UIs',
    ...overrides,
  };
}

function makeFrontmatter(overrides: Partial<RepoFrontmatter> = {}): RepoFrontmatter {
  return {
    slug: 'facebook/react',
    url: 'https://github.com/facebook/react',
    title: 'facebook/react',
    description: 'A library for building UIs',
    stars: 230_000,
    forks: 46_000,
    watchers: 6_700,
    openIssues: 1_500,
    defaultBranch: 'main',
    language: 'JavaScript',
    languages: { JavaScript: 80_000 },
    license: 'MIT',
    createdAt: '2013-05-24T16:15:54Z',
    pushedAt: '2025-06-20T10:00:00Z',
    fetchedAt: nowMinus(60_000),
    sizeKB: 102_400,
    topics: ['javascript', 'ui'],
    readme: '# React\nA library for building UIs',
    tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [], industry: [] },
    reviewStatus: 'reading',
    priority: 'P1',
    confidence: 'medium',
    personalRating: 4,
    relatedRepos: [],
    references: [],
    ...overrides,
  };
}
