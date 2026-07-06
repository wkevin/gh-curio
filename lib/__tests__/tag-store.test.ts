import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import { clearTaxonomyCache } from '../taxonomy';
import {
  listTagNotes,
  getTagNote,
  writeTagNote,
  createTag,
  deleteTag,
  stripTagFromRepos,
} from '../tag-store';
import { upsertRepo, patchRepo, listRepos } from '../repo-store';

// Mock the scraper so we don't hit the network. `vi.mock` is auto-hoisted by
// vitest, so this runs before the imports above.
vi.mock('../scraper', () => ({
  runScraper: vi.fn(),
  isUsingCustomScraper: vi.fn(() => false),
  hasUserScraper: vi.fn(() => false),
  getUserScraperPath: vi.fn(() => null),
}));

const TAXONOMY_YAML = `dimensions:
  - id: shape
    name: Shape
    color: blue
tags:
  - slug: lib
    dimension: shape
    parent: null
    name_i18n:
      zh: 库
      en: Library
  - slug: app
    dimension: shape
    parent: null
    name_i18n:
      zh: 应用
      en: Application
`;

let root: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `tag-store-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'repos'), { recursive: true });
  await fs.mkdir(path.join(root, 'tags', 'shape'), { recursive: true });
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), TAXONOMY_YAML, 'utf8');
  setRoot(root);
  clearTaxonomyCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('listTagNotes', () => {
  it('returns all tags with hasNote=false initially', async () => {
    const list = await listTagNotes('shape');
    expect(list).toHaveLength(2);
    expect(list.every((e) => e.hasNote === false)).toBe(true);
  });

  it('reports hasNote=true once a note is written', async () => {
    await writeTagNote('shape', 'lib', '# My notes about lib');
    const list = await listTagNotes('shape');
    const lib = list.find((e) => e.slug === 'lib');
    expect(lib?.hasNote).toBe(true);
  });
});

describe('writeTagNote + getTagNote', () => {
  it('round-trips a note', async () => {
    await writeTagNote('shape', 'lib', '## Usage\nCommon pattern.');
    const got = await getTagNote('shape', 'lib');
    expect(got?.meta.slug).toBe('lib');
    expect(got?.body).toContain('Common pattern');
  });

  it('returns empty body for a tag with no note yet', async () => {
    const got = await getTagNote('shape', 'app');
    expect(got?.body).toBe('');
  });

  it('rejects unknown tags', async () => {
    await expect(writeTagNote('shape', 'nonexistent', 'x')).rejects.toThrow(/Unknown tag/);
  });
});

describe('createTag', () => {
  it('adds to taxonomy and creates an empty MD file', async () => {
    await createTag({ slug: 'agent', dimension: 'shape', name: 'Agent' });
    const note = await getTagNote('shape', 'agent');
    expect(note?.meta.name).toBe('Agent');
    // Body may be empty or a single newline (gray-matter formatting).
    expect(note?.body.trim()).toBe('');
  });
});

describe('deleteTag', () => {
  it('removes from taxonomy and deletes the MD file', async () => {
    await createTag({ slug: 'todelete', dimension: 'shape', name: 'TD' });
    await writeTagNote('shape', 'todelete', 'temp content');
    await deleteTag('shape', 'todelete');
    expect(await getTagNote('shape', 'todelete')).toBeNull();
    // Verify taxonomy file no longer references it
    const yaml = await fs.readFile(path.join(root, 'data', 'taxonomy.yml'), 'utf8');
    expect(yaml).not.toContain('todelete');
  });
});

describe('stripTagFromRepos', () => {
  it('removes the tag from all repo frontmatters', async () => {
    // Create a repo with the tag
    const { runScraper } = await import('../scraper');
    vi.mocked(runScraper).mockResolvedValue({
      title: 'x/y',
      description: '',
      url: 'https://github.com/x/y',
      stars: 0, forks: 0, watchers: 0, openIssues: 0,
      language: null, languages: {}, license: null,
      createdAt: '', pushedAt: '', defaultBranch: 'main', topics: [], sizeKB: 0, readme: '',
    });
    await upsertRepo({
      url: 'x/y',
      scraped: {
        title: 'x/y',
        description: '',
        url: 'https://github.com/x/y',
        stars: 0, forks: 0, watchers: 0, openIssues: 0,
        language: null, languages: {}, license: null,
        createdAt: '', pushedAt: '', defaultBranch: 'main', topics: [], sizeKB: 0, readme: '',
      },
    });
    await patchRepo('x/y', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain-app': [] },
    });

    const before = await listRepos();
    expect(before[0].tags.shape).toContain('lib');

    const result = await stripTagFromRepos('shape', 'lib');
    expect(result.scanned).toBe(1);
    expect(result.updated).toBe(1);

    const after = await listRepos();
    expect(after[0].tags.shape).not.toContain('lib');
  });
});
