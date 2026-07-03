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
  repoFileName,
  parseRepoFileName,
} from '../repo-store';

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
    parent: null
    name: Library
  - slug: generation
    dimension: task
    parent: null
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
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

function mockMeta(overrides: Partial<any> = {}) {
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

describe('parseRepoFileName', () => {
  it('parses a valid filename', () => {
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

  it('rejects malformed names', () => {
    expect(parseRepoFileName('no-extension')).toBeNull();
    expect(parseRepoFileName('too__many__parts.md')).toBeNull();
  });
});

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
      tags: { shape: ['lib'], modality: [], task: [], 'domain-app': [] },
      personalRating: 5,
    });

    // Re-import with different metadata
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta({ stars: 2000 }) });

    const doc = await getRepo('facebook/react');
    expect(doc!.stars).toBe(2000); // GitHub-sourced updated
    expect(doc!.personalRating).toBe(5); // user field preserved
    expect(doc!.tags.shape).toContain('lib');
  });

  it('lists repos sorted by fetchedAt desc', async () => {
    await upsertRepo({ url: 'a/one', scraped: mockMeta({ title: 'a/one' }) });
    // Force a different fetchedAt by waiting
    await new Promise((r) => setTimeout(r, 10));
    await upsertRepo({ url: 'b/two', scraped: mockMeta({ title: 'b/two' }) });

    const all = await listRepos();
    expect(all.map((r) => r.slug)).toEqual(['b/two', 'a/one']);
  });
});

describe('patchRepo', () => {
  it('updates the body and frontmatter', async () => {
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await patchRepo('facebook/react', {
      body: '## My notes\n\nVery useful.',
      personalRating: 3,
    });
    const doc = await getRepo('facebook/react');
    expect(doc!.body).toContain('My notes');
    expect(doc!.personalRating).toBe(3);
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
  it('moves the file to .trash/', async () => {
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
      tags: { shape: ['lib'], modality: [], task: [], 'domain-app': [] },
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

  it('moves the file + updates frontmatter when GitHub reports a new owner/name', async () => {
    // Local file lives at facebook/react — but the scraper (after following
    // GitHub's 301 redirect, or any other redirect-aware lookup) now reports
    // the canonical html_url as `https://github.com/meta/react`.
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await patchRepo('facebook/react', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain-app': [] },
      personalRating: 5,
      body: '## Notes\nImportant context',
    });

    const newReadme = '# React (now under meta)\nRenamed org';
    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({
        title: 'react',
        url: 'https://github.com/meta/react',
        readme: newReadme,
        stars: 12345,
      }),
    );

    const result = await refreshMeta('facebook/react');
    expect(result.changed).toBe(true);
    expect(result.renamedFrom).toBe('facebook/react');

    // Old path is gone; new path exists.
    const reposDir = path.join(root, 'repos');
    const files = (await fs.readdir(reposDir)).filter((f) => f.endsWith('.md'));
    expect(files).toEqual(['meta__react.md']);
    expect(await getRepo('facebook/react')).toBeNull();

    // The new file carries the user-owned fields forward and has the
    // refreshed slug / url / readme.
    const doc = await getRepo('meta/react');
    expect(doc).not.toBeNull();
    expect(doc!.slug).toBe('meta/react');
    expect(doc!.url).toBe('https://github.com/meta/react');
    expect(doc!.readme).toBe(newReadme);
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
    const files = (await fs.readdir(reposDir)).filter((f) => f.endsWith('.md'));
    expect(files).toEqual(['facebook__react.md']);
  });

  it('refuses to clobber a pre-existing file at the rename target', async () => {
    // Two tracked repos. The scraper reports the FIRST one was renamed
    // to the same owner/name as the SECOND — collision.
    await upsertRepo({ url: 'facebook/react', scraped: mockMeta() });
    await upsertRepo({ url: 'meta/react', scraped: mockMeta({ title: 'meta/react' }) });

    vi.mocked(runScraper).mockResolvedValue(
      mockMeta({ url: 'https://github.com/meta/react' }),
    );

    await expect(refreshMeta('facebook/react')).rejects.toThrow(/target file already exists/);

    // Both originals are still on disk, untouched.
    const doc1 = await getRepo('facebook/react');
    const doc2 = await getRepo('meta/react');
    expect(doc1).not.toBeNull();
    expect(doc2).not.toBeNull();
  });
});
