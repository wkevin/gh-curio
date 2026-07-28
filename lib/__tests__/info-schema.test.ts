import { describe, it, expect } from 'vitest';
import { InfoSchema, type RepoInfo } from '../info-schema';

/**
 * Unit tests for `lib/info-schema.ts` (M11-T1).
 *
 * The schema validates the on-disk `info.json` payload. It is the
 * authoritative type for "GitHub-sourced facts only" — user fields
 * (tags, personalRating, llmSuggestedTags) live in `notes.md`, not
 * here, so they are deliberately NOT in the schema.
 *
 * Coverage targets (per M11-T1):
 *  - happy path: minimal + full payloads parse
 *  - missing fields: defaults fill them in
 *  - wrong types: rejected
 *  - extra fields: stripped (Zod default behavior, NOT strict)
 */
describe('InfoSchema', () => {
  it('accepts a minimal valid payload (all required fields)', () => {
    const parsed = InfoSchema.parse({
      slug: 'facebook/react',
      url: 'https://github.com/facebook/react',
      title: 'facebook/react',
    });
    expect(parsed.slug).toBe('facebook/react');
    expect(parsed.stars).toBe(0);
    expect(parsed.forks).toBe(0);
    expect(parsed.topics).toEqual([]);
    expect(parsed.language).toBeNull();
    expect(parsed.license).toBeNull();
    expect(parsed.languages).toEqual({});
    expect(parsed.sizeKB).toBe(0);
    expect(parsed.createdAt).toBe('');
    expect(parsed.pushedAt).toBe('');
    expect(parsed.defaultBranch).toBe('main');
  });

  it('accepts a full payload with every GitHub field populated', () => {
    const full: RepoInfo = {
      slug: 'vercel/next.js',
      url: 'https://github.com/vercel/next.js',
      title: 'Next.js',
      description: 'The React Framework',
      stars: 128000,
      forks: 27000,
      watchers: 6700,
      openIssues: 2400,
      defaultBranch: 'canary',
      language: 'TypeScript',
      languages: { TypeScript: 600000, JavaScript: 120000 },
      license: 'MIT',
      createdAt: '2016-10-05T00:00:00Z',
      pushedAt: '2025-06-20T10:00:00Z',
      sizeKB: 1024000,
      topics: ['react', 'framework', 'ssr'],
    };
    const parsed = InfoSchema.parse(full);
    expect(parsed).toEqual(full);
  });

  it('rejects a slug that does not match owner/name', () => {
    expect(() =>
      InfoSchema.parse({
        slug: 'no-slash',
        url: 'https://github.com/x',
        title: 'x',
      }),
    ).toThrow();
  });

  it('rejects a non-URL url', () => {
    expect(() =>
      InfoSchema.parse({
        slug: 'a/b',
        url: 'not-a-url',
        title: 'a/b',
      }),
    ).toThrow();
  });

  it('rejects a non-integer stars', () => {
    expect(() =>
      InfoSchema.parse({
        slug: 'a/b',
        url: 'https://github.com/a/b',
        title: 'a/b',
        stars: 1.5,
      }),
    ).toThrow();
  });

  it('rejects a negative sizeKB', () => {
    expect(() =>
      InfoSchema.parse({
        slug: 'a/b',
        url: 'https://github.com/a/b',
        title: 'a/b',
        sizeKB: -1,
      }),
    ).toThrow();
  });

  it('strips unknown extra fields (Zod default behavior)', () => {
    const parsed = InfoSchema.parse({
      slug: 'a/b',
      url: 'https://github.com/a/b',
      title: 'a/b',
      // These are NOT in the schema; they should be silently dropped.
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      personalRating: 5,
      llmSuggestedTags: [],
      body: 'this should not be persisted',
      reviewStatus: 'reading',
      unknownField: 'drop me',
    });
    // The known fields survive.
    expect(parsed.slug).toBe('a/b');
    // None of the user/LLM fields are present — that data lives in
    // `notes.md`, not `info.json`. M11-T1 deliberately moved them.
    expect(parsed).not.toHaveProperty('tags');
    expect(parsed).not.toHaveProperty('personalRating');
    expect(parsed).not.toHaveProperty('llmSuggestedTags');
    expect(parsed).not.toHaveProperty('body');
    expect(parsed).not.toHaveProperty('reviewStatus');
    expect(parsed).not.toHaveProperty('unknownField');
  });

  it('accepts nullable language / license as null', () => {
    const parsed = InfoSchema.parse({
      slug: 'a/b',
      url: 'https://github.com/a/b',
      title: 'a/b',
      language: null,
      license: null,
    });
    expect(parsed.language).toBeNull();
    expect(parsed.license).toBeNull();
  });

  it('coerces topics array elements (strings only)', () => {
    const parsed = InfoSchema.parse({
      slug: 'a/b',
      url: 'https://github.com/a/b',
      title: 'a/b',
      topics: ['ui', 'framework', 'ssr'],
    });
    expect(parsed.topics).toEqual(['ui', 'framework', 'ssr']);
  });

  it('rejects topics with non-string elements', () => {
    expect(() =>
      InfoSchema.parse({
        slug: 'a/b',
        url: 'https://github.com/a/b',
        title: 'a/b',
        topics: ['ui', 42, 'ssr'],
      }),
    ).toThrow();
  });

  it('rejects empty title (must be at least 1 char)', () => {
    expect(() =>
      InfoSchema.parse({
        slug: 'a/b',
        url: 'https://github.com/a/b',
        title: '',
      }),
    ).toThrow();
  });
});
