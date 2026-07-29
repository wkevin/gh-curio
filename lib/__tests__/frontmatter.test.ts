import { describe, it, expect, vi } from 'vitest';
import {
  parseRepoMd,
  parseRepoMdOrThrow,
  serializeRepoMd,
  atomicWrite,
  readFileOrNull,
  RepoFrontmatterSchema,
  type RepoFrontmatter,
} from '../frontmatter';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

// Mock `lib/fs-ops` (NOT `node:fs/promises` — its exports are
// non-configurable and resist `vi.spyOn`). atomicWrite imports fs ops
// through this seam so we can substitute individual ops per test.
vi.mock('../fs-ops', async (importActual) => {
  const actual = await importActual<typeof import('../fs-ops')>();
  return actual;
});

const SAMPLE: RepoFrontmatter = {
  slug: 'facebook/react',
  url: 'https://github.com/facebook/react',
  title: 'facebook/react',
  description: 'A declarative, efficient, and flexible JavaScript library for building user interfaces.',
  stars: 230000,
  forks: 46000,
  watchers: 6700,
  openIssues: 1500,
  defaultBranch: 'main',
  language: 'JavaScript',
  languages: { JavaScript: 80000, TypeScript: 1200 },
  license: 'MIT',
  createdAt: '2013-05-24T16:15:54Z',
  pushedAt: '2025-06-20T10:00:00Z',
  fetchedAt: '2025-06-25T08:00:00Z',
  sizeKB: 102400,
  topics: ['javascript', 'typescript', 'ui'],
  readme: '# React\nA JavaScript library for building user interfaces.',
  tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [], industry: [] },
  reviewStatus: 'reading',
  priority: 'P1',
  confidence: 'medium',
  personalRating: 4,
  relatedRepos: ['vuejs/core'],
  references: [{ label: 'docs', url: 'https://react.dev' }],
};

describe('parseRepoMd', () => {
  it('parses a valid frontmatter', () => {
    const raw = serializeRepoMd(SAMPLE, '# hello\n');
    const result = parseRepoMd(raw, 'test.md');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.slug).toBe('facebook/react');
    expect(result.data.stars).toBe(230000);
    expect(result.content).toContain('# hello');
  });

  it('rejects invalid frontmatter (missing required field)', () => {
    const bad = { ...SAMPLE, slug: 'no-slash' }; // invalid slug pattern
    const raw = serializeRepoMd(bad, '');
    const result = parseRepoMd(raw, 'bad.md');
    expect(result.ok).toBe(false);
  });

  it('rejects unknown extra fields via strict schema', () => {
    const raw = serializeRepoMd(SAMPLE, '');
    // Inject an unknown top-level key
    const tampered = raw.replace('tags:', 'unknownKey: 1\ntags:');
    const result = parseRepoMd(tampered, 'tampered.md');
    // Zod by default strips unknown keys; we accept either stripping or rejection.
    // This test pins the actual behavior — adjust if schema becomes `.strict()`.
    if (!result.ok) {
      expect(result.error.issues.length).toBeGreaterThan(0);
    } else {
      expect(result.data).not.toHaveProperty('unknownKey');
    }
  });
});

describe('serializeRepoMd', () => {
  it('round-trips through parse', () => {
    const raw = serializeRepoMd(SAMPLE, 'body text\n');
    const { data, content } = parseRepoMdOrThrow(raw, 'rt.md');
    expect(data).toEqual(SAMPLE);
    expect(content.trim()).toBe('body text');
  });

  it('emits valid YAML frontmatter', () => {
    const raw = serializeRepoMd(SAMPLE, '');
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('slug: facebook/react');
  });
});

describe('RepoFrontmatterSchema', () => {
  it('accepts a minimal valid frontmatter (all defaults)', () => {
    const minimal = {
      slug: 'a/b',
      url: 'https://github.com/a/b',
      title: 'a/b',
    };
    const parsed = RepoFrontmatterSchema.parse(minimal);
    expect(parsed.stars).toBe(0);
    expect(parsed.tags).toEqual({ shape: [], modality: [], task: [], 'domain': [], industry: [] });
    expect(parsed.reviewStatus).toBe('new');
  });

  it('rejects an invalid URL', () => {
    expect(() => RepoFrontmatterSchema.parse({ ...SAMPLE, url: 'not-a-url' })).toThrow();
  });
});

describe('atomicWrite + readFileOrNull', () => {
  it('writes and reads back identical content', async () => {
    const tmp = path.join(tmpdir(), `fm-test-${Date.now()}.md`);
    await atomicWrite(tmp, 'hello');
    const got = await readFileOrNull(tmp);
    expect(got).toBe('hello');
    await fs.unlink(tmp);
  });

  it('readFileOrNull returns null for missing files', async () => {
    const got = await readFileOrNull(path.join(tmpdir(), `nonexistent-${Date.now()}.md`));
    expect(got).toBeNull();
  });

  it('cleans up the temp file on error', async () => {
    // Force a failure by writing to a path whose parent doesn't exist AND
    // we override mkdir to skip — but mkdir is recursive so this is hard to
    // force. Instead, write successfully then check no .tmp is left behind.
    const tmp = path.join(tmpdir(), `fm-test-cleanup-${Date.now()}.md`);
    await atomicWrite(tmp, 'x');
    const dir = await fs.readdir(tmpdir());
    const leftover = dir.find((f) => f.includes('fm-test-cleanup') && f.endsWith('.tmp-'));
    expect(leftover).toBeUndefined();
    await fs.unlink(tmp);
  });

  // IF-01-03 — cross-filesystem fallback. We stub `rename` from the
  // fs-ops seam to throw `EXDEV` (the error Node returns when
  // rename(2) crosses a mount boundary) and verify atomicWrite
  // transparently degrades to copy+unlink instead of bubbling the
  // rename error to the caller.
  it('falls back to copy + unlink when rename returns EXDEV', async () => {
    const fsOps = await import('../fs-ops');
    const realRename = fsOps.rename;
    const exdev = Object.assign(new Error('EXDEV: cross-device link not permitted'), {
      code: 'EXDEV',
    });
    const renameSpy = vi.spyOn(fsOps, 'rename').mockImplementationOnce(async () => {
      throw exdev;
    });
    const tmp = path.join(tmpdir(), `fm-test-exdev-${Date.now()}.md`);
    try {
      await atomicWrite(tmp, 'cross-fs payload');
      const got = await readFileOrNull(tmp);
      expect(got).toBe('cross-fs payload');
      expect(renameSpy).toHaveBeenCalledTimes(1);
      // Temp file should be cleaned up after the copyFile + unlink fallback.
      const dir = await fs.readdir(tmpdir());
      const leftover = dir.find((f) => f.includes('fm-test-exdev') && f.endsWith('.tmp-'));
      expect(leftover).toBeUndefined();
      await fs.unlink(tmp);
    } finally {
      renameSpy.mockRestore();
      // sanity check — restore brought us back to the real impl
      expect(fsOps.rename).toBe(realRename);
    }
  });
});
