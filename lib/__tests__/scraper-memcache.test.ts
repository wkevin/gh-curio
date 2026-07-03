import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

// Mock the GitHub module BEFORE importing the scraper. `vi.mock` is hoisted
// to the top of the file by Vitest, so this takes effect for every import
// below. We return a `fetchRepoMeta` that synthesizes a `RepoMeta` per
// `owner/name` and tracks the number of calls so tests can assert that
// the LRU bound triggered a re-fetch.
vi.mock('../github', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../github')>();
  return {
    ...actual,
    fetchRepoMeta: vi.fn(async (urlOrId: string) => {
      const id = urlOrId.replace(/^https?:\/\/github\.com\//, '');
      const [owner, name] = id.split('/');
      return {
        title: `${owner}/${name}`,
        description: 'fake',
        url: `https://github.com/${owner}/${name}`,
        stars: 0,
        forks: 0,
        watchers: 0,
        openIssues: 0,
        language: null,
        languages: {},
        license: null,
        createdAt: '',
        pushedAt: '',
        defaultBranch: 'main',
        topics: [],
        sizeKB: 0,
        readme: '',
      };
    }),
  };
});

import { setRoot } from '../path';
import { clearTaxonomyCache } from '../taxonomy';
import {
  runScraper,
  invalidateScraperCache,
  clearMemCache,
  memCacheSize,
} from '../scraper';
import { fetchRepoMeta } from '../github';

/**
 * Tests for the scraper's in-memory LRU bound. The contract is:
 *  - 2000-entry cap; inserting past that evicts the LRU.
 *  - 7-day TTL matches the on-disk cache (so memCache + on-disk never
 *    disagree on freshness).
 *  - `clearMemCache()` drops everything; `invalidateScraperCache(repo)`
 *    drops just that repo.
 */

let root: string;
let prevCacheDir: string | undefined;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `scraper-memcache-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'repos'), { recursive: true });
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), 'dimensions: []\ntags: []\n', 'utf8');
  setRoot(root);
  clearTaxonomyCache();

  // Redirect the on-disk cache to a per-test tmp dir so we don't pollute
  // the user's real cache.
  prevCacheDir = process.env.CURIO_CACHE_DIR;
  process.env.CURIO_CACHE_DIR = path.join(root, '.cache');

  vi.mocked(fetchRepoMeta).mockClear();
  // Wipe the LRU between tests so eviction state doesn't leak.
  clearMemCache();
});

afterEach(async () => {
  if (prevCacheDir === undefined) delete process.env.CURIO_CACHE_DIR;
  else process.env.CURIO_CACHE_DIR = prevCacheDir;
  await fs.rm(root, { recursive: true, force: true });
});

describe('scraper memCache LRU bound', () => {
  it('populates memCache on a miss and serves from it on the next call', async () => {
    expect(memCacheSize()).toBe(0);
    await runScraper('facebook/react');
    expect(vi.mocked(fetchRepoMeta)).toHaveBeenCalledTimes(1);
    expect(memCacheSize()).toBe(1);

    await runScraper('facebook/react');
    // Second call must hit memCache — fetchRepoMeta NOT called again.
    expect(vi.mocked(fetchRepoMeta)).toHaveBeenCalledTimes(1);
    expect(memCacheSize()).toBe(1);
  });

  it('holds multiple entries up to the cap (2000)', async () => {
    // We don't actually fill 2000 entries (slow) — we just verify that
    // multiple distinct repos coexist in memCache and that all hit on
    // a re-read.
    await runScraper('a/one');
    await runScraper('b/two');
    await runScraper('c/three');
    expect(memCacheSize()).toBe(3);
    expect(vi.mocked(fetchRepoMeta)).toHaveBeenCalledTimes(3);

    await runScraper('a/one');
    await runScraper('b/two');
    await runScraper('c/three');
    // No new fetches — all from memCache.
    expect(vi.mocked(fetchRepoMeta)).toHaveBeenCalledTimes(3);
  });

  it('clearMemCache drops every entry', async () => {
    await runScraper('facebook/react');
    await runScraper('vuejs/vue');
    expect(memCacheSize()).toBe(2);

    clearMemCache();
    expect(memCacheSize()).toBe(0);

    // Next call must re-fetch (and write to on-disk cache too, but that's
    // a separate layer).
    await runScraper('facebook/react');
    expect(vi.mocked(fetchRepoMeta)).toHaveBeenCalledTimes(2); // +1
  });

  it('invalidateScraperCache drops only the targeted repo', async () => {
    await runScraper('facebook/react');
    await runScraper('vuejs/vue');
    expect(memCacheSize()).toBe(2);

    await invalidateScraperCache('facebook/react');
    expect(memCacheSize()).toBe(1);

    // The targeted repo must re-fetch on the next call; the other stays cached.
    const before = vi.mocked(fetchRepoMeta).mock.calls.length;
    await runScraper('facebook/react');
    await runScraper('vuejs/vue');
    expect(vi.mocked(fetchRepoMeta).mock.calls.length).toBe(before + 1);
  });
});