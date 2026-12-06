import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import { clearTaxonomyCache } from '../taxonomy';

// Mock the scraper so we don't hit the network
vi.mock('../scraper', () => ({
  runScraper: vi.fn(),
  isUsingCustomScraper: vi.fn(() => false),
  hasUserScraper: vi.fn(() => false),
  getUserScraperPath: vi.fn(() => null),
}));

import { runScraper } from '../scraper';
import {
  listRepos,
  getRepo,
  upsertRepo,
  patchRepo,
  deleteRepo,
  refreshMeta,
  invalidateRepoListCache,
  repoListCacheSize,
  readAllReposFromDisk,
  hasNotes,
  readRepoInfo,
  readRepoNotes,
  readRepoReadme,
  writeRepoInfo,
  writeRepoNotes,
  writeRepoReadme,
  parseRepoFileName,
  parseRepoDirName,
} from '../repo-store';
import { type RepoInfo } from '../info-schema';
import { NotesSchema, type RepoNotes } from '../notes-schema';
import { type RepoMeta } from '../github';

const TAXONOMY_YAML = `dimensions:
  - id: shape
    name: Shape
    color: blue
  - id: task
    name: Task
    color: green
tags:
  - slug: lib
    dimension: shape
    name: Library
  - slug: generation
    dimension: task
    name: Generation
`;

let root: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `repo-store-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'repos'), { recursive: true });
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), TAXONOMY_YAML, 'utf8');
  setRoot(root);
  clearTaxonomyCache();
  vi.mocked(runScraper).mockReset();
  // Drop the listRepos result cache so prior tests don't pollute this one.
  invalidateRepoListCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

function mockMeta(overrides: Partial<RepoMeta> = {}): RepoMeta {
  return {
    title: 'facebook/react',
    description: 'A library for building UIs',
    url: 'https://github.com/facebook/react',
    stars: 1000,
    forks: 200,
    watchers: 50,
    openIssues: 10,
    language: 'JavaScript',
    languages: { JavaScript: 5000 },
    license: 'MIT',
    createdAt: '2013-01-01T00:00:00Z',
    pushedAt: '2025-01-01T00:00:00Z',
    defaultBranch: 'main',
    topics: ['ui'],
    sizeKB: 1024,
    readme: '# React\nA library for building UIs',
    ...overrides,
  };
}

function makeInfo(overrides: Partial<RepoInfo> = {}): RepoInfo {
  return {
    slug: 'a/one',
    url: 'https://github.com/a/one',
    title: 'a/one',
    description: '',
    stars: 0,
    forks: 0,
    watchers: 0,
    openIssues: 0,
    defaultBranch: 'main',
    language: null,
    languages: {},
    license: null,
    createdAt: '',
    pushedAt: '',
    sizeKB: 0,
    topics: [],
    ...overrides,
  };
}

function makeNotes(overrides: Partial<RepoNotes> = {}): RepoNotes {
  return {
    tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    personalRating: null,
    relatedRepos: [],
    references: [],
    ...overrides,
  };
}

describe('parseRepoFileName / parseRepoDirName', () => {
  it('parses a valid MD filename', () => {
    expect(parseRepoFileName('facebook__react.md')).toEqual({
      owner: 'facebook',
      name: 'react',
    });
  });

  it('handles dots and dashes in owner/name', () => {
    expect(parseRepoFileName('vue.js__vue-3.md')).toEqual({
      owner: 'vue.js',
      name: 'vue-3',
    });
  });

  it('rejects malformed MD filenames', () => {
    expect(parseRepoFileName('no-extension')).toBeNull();
    expect(parseRepoFileName('too__many__parts.md')).toBeNull();
  });

  it('parses a valid directory name', () => {
    expect(parseRepoDirName('facebook__react')).toEqual({
      owner: 'facebook',
      name: 'react',
    });
  });

  it('rejects malformed directory names', () => {
    expect(parseRepoDirName('no-double-underscore')).toBeNull();
    expect(parseRepoDirName('too__many__parts')).toBeNull();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  listRepos result cache (M2-T3 + M11-T1)                                  */
/* ────────────────────────────────────────────────────────────────────────── */

describe('listRepos cache (M2-T3)', () => {
  it('caches the list result so a second call is served from memory', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    invalidateRepoListCache(); // first call should miss
    expect(repoListCacheSize()).toBe(0);

    const first = await listRepos();
    expect(first).toHaveLength(1);
    expect(repoListCacheSize()).toBe(1);

    // Mutate the directory on disk under the cache's nose — a real
    // external edit (vim) that bypasses our write APIs. The cache
    // should NOT pick it up because TTL hasn't elapsed and no
    // invalidation fired.
    await new Promise((r) => setTimeout(r, 5));
    await fs.mkdir(path.join(root, 'repos', 'b__two'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'b__two', 'info.json'),
      JSON.stringify(makeInfo({ slug: 'b/two', url: 'https://github.com/b/two', title: 'b/two' })),
      'utf8',
    );

    const cached = await listRepos();
    expect(cached).toHaveLength(1); // still 1: cache served the old result
    expect(cached[0].slug).toBe('a/one');
  });

  it('upsertRepo invalidates the cache so the new repo is visible', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    await listRepos(); // populate cache
    expect(repoListCacheSize()).toBe(1);

    await upsertRepo({ url: 'b/two', scraped: mockMeta({ title: 'b/two' }) });

    // The cache should have been invalidated by the upsert, so the next
    // call sees both repos.
    const all = await listRepos();
    expect(all.map((r) => r.slug).sort()).toEqual(['a/one', 'b/two']);
  });

  it('patchRepo invalidates the cache', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    await listRepos();
    expect(repoListCacheSize()).toBe(1);

    await patchRepo('a/one', { personalRating: 5 });
    expect(repoListCacheSize()).toBe(0);

    const all = await listRepos();
    expect(all).toHaveLength(1);
  });

  it('deleteRepo invalidates the cache', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    await upsertRepo({ url: 'b/two', scraped: mockMeta({ title: 'b/two' }) });
    await listRepos();
    expect(repoListCacheSize()).toBe(1);

    await deleteRepo('a/one');

    const all = await listRepos();
    expect(all.map((r) => r.slug)).toEqual(['b/two']);
  });

  it('refreshMeta invalidates the cache', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    await listRepos();
    expect(repoListCacheSize()).toBe(1);

    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({ stars: 5000, url: 'https://github.com/a/one' }),
    );
    await refreshMeta('a/one');

    const all = await listRepos();
    expect(all).toHaveLength(1);
  });

  it('readAllReposFromDisk bypasses the cache', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    await listRepos(); // warm cache (size=1)

    // Drop a second directory on disk; cache would hide it for `listRepos()`,
    // but `readAllReposFromDisk()` always re-scans.
    await fs.mkdir(path.join(root, 'repos', 'b__two'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'b__two', 'info.json'),
      JSON.stringify(makeInfo({ slug: 'b/two', url: 'https://github.com/b/two', title: 'b/two' })),
      'utf8',
    );
    const fresh = await readAllReposFromDisk();
    expect(fresh).toHaveLength(2);
    // The cache must still be populated.
    expect(repoListCacheSize()).toBe(1);
  });

  it('invalidateRepoListCache clears the cache manually', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    await listRepos();
    expect(repoListCacheSize()).toBe(1);

    invalidateRepoListCache();
    expect(repoListCacheSize()).toBe(0);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  upsertRepo + getRepo + listRepos                                         */
/* ────────────────────────────────────────────────────────────────────────── */

describe('upsertRepo + getRepo + listRepos', () => {
  it('creates a repo file and reads it back', async () => {
    const meta = mockMeta();
    const { slug } = await upsertRepo({ url: 'facebook/react', scraped: meta });
    expect(slug).toBe('facebook/react');

    const doc = await getRepo(slug);
    expect(doc).not.toBeNull();
    expect(doc!.title).toBe('facebook/react');
    expect(doc!.stars).toBe(1000);
  });

  it('preserves user fields on re-import', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    // User sets a tag and rating
    await patchRepo('facebook/react', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      personalRating: 5,
    });

    // Re-import with different metadata
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta({ stars: 2000 }) });

    const doc = await getRepo('facebook/react');
    expect(doc!.stars).toBe(2000); // GitHub-sourced updated
    expect(doc!.personalRating).toBe(5); // user field preserved
    expect(doc!.tags.shape).toContain('lib');
  });

  it('lists repos sorted by mtime desc', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    // Force a different mtime by waiting
    await new Promise((r) => setTimeout(r, 10));
    await upsertRepo({ url: 'b/two', scraped: mockMeta({ title: 'b/two' }) });

    const all = await listRepos();
    expect(all.map((r) => r.slug)).toEqual(['b/two', 'a/one']);
  });

  it('does NOT create notes.md when there is no user input', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    const notes = await readRepoNotes('a/one');
    expect(notes).toBeNull();
    expect(await hasNotes('a/one')).toBe(false);
  });
});

describe('patchRepo', () => {
  it('updates the body and frontmatter via the notes.md sibling', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await patchRepo('facebook/react', {
      body: '## My notes\n\nVery useful.',
      personalRating: 3,
    });
    const doc = await getRepo('facebook/react');
    expect(doc!.body).toContain('My notes');
    expect(doc!.personalRating).toBe(3);
    const notes = await readRepoNotes('facebook/react');
    expect(notes?.body).toContain('My notes');
  });

  it('deletes notes.md when emptied (no tag + no body)', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await patchRepo('facebook/react', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      body: 'hello',
    });
    expect(await hasNotes('facebook/react')).toBe(true);

    // Remove tag + body → notes.md should be rm-ed.
    await patchRepo('facebook/react', {
      tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      body: '',
    });
    expect(await hasNotes('facebook/react')).toBe(false);
    expect(await readRepoNotes('facebook/react')).toBeNull();
  });
});

describe('sizeKB (GitHub-sourced)', () => {
  it('round-trips the size field on upsert', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta({ sizeKB: 4096 }) });
    const doc = await getRepo('facebook/react');
    expect(doc!.sizeKB).toBe(4096);
  });

  it('updates size on refresh', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta({ sizeKB: 1024 }) });
    vi.mocked(runScraper).mockResolvedValue(mockMeta({ sizeKB: 8192 }));
    await refreshMeta('facebook/react');
    const doc = await getRepo('facebook/react');
    expect(doc!.sizeKB).toBe(8192);
  });
});

describe('deleteRepo (soft)', () => {
  it('moves the per-repo directory to .trash/', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await deleteRepo('facebook/react', { hard: false });
    expect(await getRepo('facebook/react')).toBeNull();
    const trashDir = path.join(root, '.trash');
    const files = await fs.readdir(trashDir);
    expect(files.some((f) => f.startsWith('facebook__react'))).toBe(true);
  });
});

describe('refreshMeta', () => {
  it('overwrites only GitHub-sourced fields', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await patchRepo('facebook/react', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      personalRating: 4,
      body: '## My take\nGreat lib',
    });

    // Re-mock with new metadata
    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({ stars: 9999, description: 'NEW DESC' }),
    );
    const result = await refreshMeta('facebook/react');
    expect(result.changed).toBe(true);

    const doc = await getRepo('facebook/react');
    expect(doc!.stars).toBe(9999);
    expect(doc!.personalRating).toBe(4);
    expect(doc!.body).toContain('My take');
    // Description should NOT be overwritten on refresh (it's user-editable).
    expect(doc!.description).not.toBe('NEW DESC');
  });

  it('moves the per-repo directory + updates info.json when GitHub reports a new owner/name', async () => {
    // Local repo lives at facebook/react — but the scraper (after following
    // GitHub's 301 redirect, or any other redirect-aware lookup) now reports
    // the canonical html_url as `https://github.com/meta/react`.
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await patchRepo('facebook/react', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      personalRating: 5,
      body: '## Notes\nImportant context',
    });

    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({
        title: 'react',
        url: 'https://github.com/meta/react',
        stars: 12345,
      }),
    );

    const result = await refreshMeta('facebook/react');
    expect(result.changed).toBe(true);
    expect(result.renamedFrom).toBe('facebook/react');

    // Old directory is gone; new directory exists.
    const reposDir = path.join(root, 'repos');
    const dirs = (await fs.readdir(reposDir)).filter((f) => !f.includes('.'));
    expect(dirs).toEqual(['meta__react']);
    expect(await getRepo('facebook/react')).toBeNull();

    // The new repo carries the user-owned fields forward and has the
    // refreshed slug / url.
    const doc = await getRepo('meta/react');
    expect(doc).not.toBeNull();
    expect(doc!.slug).toBe('meta/react');
    expect(doc!.url).toBe('https://github.com/meta/react');
    expect(doc!.personalRating).toBe(5);
    expect(doc!.tags.shape).toContain('lib');
    expect(doc!.body).toContain('Important context');
    expect(doc!.stars).toBe(12345);
  });

  it('updates only the name when only the repo name changed', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({
        title: 'react-fork',
        url: 'https://github.com/facebook/react-fork',
      }),
    );
    const result = await refreshMeta('facebook/react');
    expect(result.changed).toBe(true);
    expect(result.renamedFrom).toBe('facebook/react');
    expect(await getRepo('facebook/react')).toBeNull();
    const doc = await getRepo('facebook/react-fork');
    expect(doc).not.toBeNull();
    expect(doc!.slug).toBe('facebook/react-fork');
    expect(doc!.url).toBe('https://github.com/facebook/react-fork');
  });

  it('does not move or return renamedFrom when owner/name are unchanged', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({ stars: 5000, url: 'https://github.com/facebook/react' }),
    );
    const result = await refreshMeta('facebook/react');
    expect(result.changed).toBe(true);
    expect(result.renamedFrom).toBeUndefined();
    const doc = await getRepo('facebook/react');
    expect(doc).not.toBeNull();
    expect(doc!.stars).toBe(5000);
    const reposDir = path.join(root, 'repos');
    const dirs = (await fs.readdir(reposDir)).filter((f) => !f.includes('.'));
    expect(dirs).toEqual(['facebook__react']);
  });

  it('refuses to clobber a pre-existing directory at the rename target', async () => {
    // Two tracked repos. The scraper reports the FIRST one was renamed
    // to the same owner/name as the SECOND — collision.
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await upsertRepo({ url: 'meta/react', scraped: mockMeta({ title: 'meta/react' }) });

    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({ url: 'https://github.com/meta/react' }),
    );

    await expect(refreshMeta('facebook/react')).rejects.toThrow(/target directory already exists/);

    // Both originals are still on disk, untouched.
    const doc1 = await getRepo('facebook/react');
    const doc2 = await getRepo('meta/react');
    expect(doc1).not.toBeNull();
    expect(doc2).not.toBeNull();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T1 — writeRepoInfo / writeRepoNotes / writeRepoReadme round-trips     */
/* ────────────────────────────────────────────────────────────────────────── */

describe('writeRepoInfo (M11-T1)', () => {
  it('round-trips a payload (JSON write + read)', async () => {
    const info: RepoInfo = makeInfo({
      slug: 'facebook/react',
      title: 'facebook/react',
      stars: 12345,
      language: 'TypeScript',
      topics: ['ui', 'framework'],
    });
    await writeRepoInfo('facebook/react', info);
    const got = await readRepoInfo('facebook/react');
    expect(got).not.toBeNull();
    expect(got!.stars).toBe(12345);
    expect(got!.language).toBe('TypeScript');
    expect(got!.topics).toEqual(['ui', 'framework']);
    expect(got!.fetchedAt).not.toBe(''); // mtime surfaced
  });

  it('strips extra unknown fields (Zod default behavior)', async () => {
    // Drop a JSON with an extra key on disk; readRepoInfo should drop it.
    const slug = 'a/one';
    const id = { owner: 'a', name: 'one' };
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify({
        slug,
        url: 'https://github.com/a/one',
        title: 'a/one',
        unknownKey: 'strip me',
        extra: 42,
      }),
      'utf8',
    );
    void id;
    const got = await readRepoInfo(slug);
    expect(got).not.toBeNull();
    expect(got).not.toHaveProperty('unknownKey');
    expect(got).not.toHaveProperty('extra');
  });

  it('returns null on missing file', async () => {
    expect(await readRepoInfo('a/missing')).toBeNull();
  });

  it('returns null on corrupt JSON', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      '{ this is not valid JSON',
      'utf8',
    );
    expect(await readRepoInfo('a/one')).toBeNull();
  });
});

describe('writeRepoNotes (M11-T1)', () => {
  it('round-trips frontmatter + body (gray-matter write + read)', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );

    const notes = makeNotes({
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      personalRating: 4,
      reviewStatus: 'reading',
    });
    await writeRepoNotes('a/one', notes, '## My take\nAwesome');

    const got = await readRepoNotes('a/one');
    expect(got).not.toBeNull();
    expect(got!.body).toContain('Awesome');
    expect(got!.notes.tags.shape).toEqual(['lib']);
    expect(got!.notes.personalRating).toBe(4);
    expect(got!.notes.reviewStatus).toBe('reading');
  });

  it('rm-s the file when the resulting payload is empty (no tag + no body)', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );

    // First, write a non-empty notes.md so we have something to delete.
    await writeRepoNotes(
      'a/one',
      makeNotes({ tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] } }),
      'some body',
    );
    expect(await readRepoNotes('a/one')).not.toBeNull();

    // Now empty it — should `rm` the file, NOT write an empty MD.
    await writeRepoNotes('a/one', makeNotes(), '');
    expect(await readRepoNotes('a/one')).toBeNull();
  });

  it('does not create notes.md when first write is empty (no tag + no body)', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );

    await writeRepoNotes('a/one', makeNotes(), '');
    expect(await readRepoNotes('a/one')).toBeNull();
  });
});

describe('writeRepoReadme (M11-T1)', () => {
  it('round-trips body content', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );
    await writeRepoReadme('a/one', '# Hello\n\nThis is the readme.');
    expect(await readRepoReadme('a/one')).toBe('# Hello\n\nThis is the readme.');
  });

  it('rm-s the file when called with empty content', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );
    await writeRepoReadme('a/one', 'something');
    expect(await readRepoReadme('a/one')).toBe('something');
    await writeRepoReadme('a/one', '');
    expect(await readRepoReadme('a/one')).toBeNull();
  });

  it('does not create readme.md when first write is empty', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );
    await writeRepoReadme('a/one', '');
    expect(await readRepoReadme('a/one')).toBeNull();
  });

  it('truncates oversize readme at MAX_README_BYTES with a <!-- truncated --> marker (M11-T2)', async () => {
    // 600KB payload — well over MAX_README_BYTES (512KB). The write path
    // must clip the body and append the marker so the LLM tagger can tell
    // the input is incomplete. This protects against hostile / pathological
    // READMEs (e.g. 50MB of Lorem Ipsum) blowing up the on-disk footprint.
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );
    const oversize = 'x'.repeat(600 * 1024);
    await writeRepoReadme('a/one', oversize);

    const stored = await readRepoReadme('a/one');
    expect(stored).not.toBeNull();
    // The marker must be present so downstream consumers can detect it.
    expect(stored).toContain('<!-- truncated -->');
    // The body must end with the marker — i.e. the original `xxx...`
    // payload was clipped to a fixed window, then the marker was appended.
    expect(stored!.endsWith('<!-- truncated -->\n')).toBe(true);
    // The stored length should be close to MAX_README_BYTES + marker +
    // a leading newline. The exact cap is 512KB content + ~21 bytes of
    // marker; assert it is under 1MB (the LLM input would never be
    // bigger than that).
    expect(stored!.length).toBeLessThan(1024 * 1024);
    // And the FIRST part of the stored content must be the original
    // payload (no garbage was prepended).
    expect(stored!.startsWith('x'.repeat(1024))).toBe(true);
  });

  it('does NOT mark short readmes as truncated (M11-T2)', async () => {
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'info.json'),
      JSON.stringify(makeInfo()),
      'utf8',
    );
    // Just under the cap (512KB - 1) — must pass through verbatim.
    const safe = 'y'.repeat(512 * 1024 - 1);
    await writeRepoReadme('a/one', safe);
    const stored = await readRepoReadme('a/one');
    expect(stored).toBe(safe);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T1 — list / info.json existence gating                                */
/* ────────────────────────────────────────────────────────────────────────── */

describe('list / missing-info gating (M11-T1)', () => {
  it('skips directories with no info.json (logs a warn, returns no entry)', async () => {
    // Create a directory under repos/ that has only a notes.md — should
    // be skipped on listRepos.
    await fs.mkdir(path.join(root, 'repos', 'a__one'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'repos', 'a__one', 'notes.md'),
      '---\nslug: a/one\n---\nbody',
      'utf8',
    );
    const all = await listRepos();
    expect(all.map((r) => r.slug)).not.toContain('a/one');
  });

  it('returns empty array when repos/ is missing', async () => {
    await fs.rm(path.join(root, 'repos'), { recursive: true, force: true });
    expect(await listRepos()).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T1 — lazy migration of flat repos/<slug>.md → <slug>/{info.json,..}   */
/* ────────────────────────────────────────────────────────────────────────── */

describe('lazy migration of flat repos/<slug>.md (M11-T1)', () => {
  it('migrates a flat file into the new directory layout on first read', async () => {
    const slug = 'facebook/react';
    // Drop a legacy flat MD onto disk directly.
    const flat = path.join(root, 'repos', 'facebook__react.md');
    const body = '## My old notes\nImportant context';
    const readmeSeed = '# React\nA library for building UIs';
    const flatContent = [
      '---',
      `slug: ${slug}`,
      'url: https://github.com/facebook/react',
      `title: ${slug}`,
      'description: legacy repo',
      'stars: 100',
      'forks: 5',
      'watchers: 1',
      'openIssues: 0',
      'defaultBranch: main',
      'language: JavaScript',
      'languages: { JavaScript: 1000 }',
      'license: MIT',
      'createdAt: "2013-01-01T00:00:00Z"',
      'pushedAt: "2025-01-01T00:00:00Z"',
      'fetchedAt: ""',
      'sizeKB: 1024',
      'topics: [legacy]',
      `readme: "${readmeSeed.replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`,
      'tags: { shape: [lib], modality: [], task: [], "domain": [] }',
      'reviewStatus: reading',
      'priority: P1',
      'confidence: medium',
      'personalRating: 3',
      'relatedRepos: []',
      'references: []',
      '---',
      body,
    ].join('\n');
    await fs.writeFile(flat, flatContent, 'utf8');

    // First read triggers migration.
    const doc = await getRepo(slug);
    expect(doc).not.toBeNull();
    expect(doc!.title).toBe('facebook/react');
    expect(doc!.body).toContain('My old notes');
    expect(doc!.tags.shape).toContain('lib');
    expect(doc!.personalRating).toBe(3);
    expect(doc!.readme).toBe(readmeSeed);

    // The flat MD is gone; the per-repo directory has info.json + notes.md
    // + readme.md (seeded from the legacy frontmatter.readme field).
    const dir = path.join(root, 'repos', 'facebook__react');
    const files = (await fs.readdir(dir)).sort();
    expect(files).toContain('info.json');
    expect(files).toContain('notes.md');
    expect(files).toContain('readme.md');
    // The flat file should be gone.
    await expect(fs.access(flat)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('leaves a corrupt flat file in place (does not destructively migrate)', async () => {
    const flat = path.join(root, 'repos', 'broken__repo.md');
    await fs.writeFile(flat, 'totally not yaml', 'utf8');

    const doc = await getRepo('broken/repo');
    expect(doc).toBeNull();
    // The flat file is still there — we did not destructively move it.
    await expect(fs.access(flat)).resolves.toBeUndefined();
  });
});
