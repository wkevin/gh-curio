import { describe, it, expect } from 'vitest';
import { NotesSchema, isNotesEmpty, type RepoNotes } from '../notes-schema';

/**
 * Unit tests for `lib/notes-schema.ts` (M11-T1).
 *
 * The schema validates the `notes.md` frontmatter — every field is
 * either user-editable (tags, reviewStatus, personalRating, …) or
 * LLM-derived (llmSuggestedTags, llmNeedsReview). None of them are
 * GitHub-sourced; a re-fetch from GitHub must NEVER touch them.
 *
 * Coverage targets (per M11-T1):
 *  - happy path: minimal + full payloads parse
 *  - missing tags: defaults to an empty bucket for every dimension
 *  - missing derived fields (llm*, relatedRepos, references): all
 *    optional with sensible defaults
 *  - body is NOT in the schema — the body is handled separately by
 *    gray-matter and is just a string from the store's perspective
 *  - isNotesEmpty: the predicate that decides between writing notes.md
 *    and `rm`-ing the existing one
 */
describe('NotesSchema', () => {
  it('accepts a minimal empty payload (all defaults)', () => {
    const parsed = NotesSchema.parse({});
    expect(parsed.tags).toEqual({ shape: [], modality: [], task: [], 'domain': [], industry: [] });
    expect(parsed.reviewStatus).toBe('new');
    expect(parsed.priority).toBe('P2');
    expect(parsed.confidence).toBe('low');
    expect(parsed.personalRating).toBeNull();
    expect(parsed.relatedRepos).toEqual([]);
    expect(parsed.references).toEqual([]);
    expect(parsed.llmSuggestedTags).toBeUndefined();
    expect(parsed.llmNeedsReview).toBeUndefined();
  });

  it('accepts a full payload with every user/LLM field populated', () => {
    const full: Partial<RepoNotes> = {
      tags: { shape: ['lib', 'framework'], modality: ['text'], task: ['generation'], 'domain': [], industry: [] },
      llmSuggestedTags: [
        { slug: 'lib', dimension: 'shape', confidence: 0.92, rationale: 'library patterns' },
      ],
      llmNeedsReview: true,
      reviewStatus: 'reading',
      priority: 'P1',
      confidence: 'medium',
      personalRating: 4,
      relatedRepos: ['vuejs/core', 'sveltejs/svelte'],
      references: [{ label: 'docs', url: 'https://example.com/docs' }],
    };
    const parsed = NotesSchema.parse(full);
    expect(parsed.tags.shape).toEqual(['lib', 'framework']);
    expect(parsed.llmSuggestedTags).toHaveLength(1);
    expect(parsed.llmNeedsReview).toBe(true);
    expect(parsed.personalRating).toBe(4);
    expect(parsed.relatedRepos).toEqual(['vuejs/core', 'sveltejs/svelte']);
  });

  it('defaults each tag dimension to [] when omitted', () => {
    const parsed = NotesSchema.parse({ tags: { shape: ['lib'] } });
    expect(parsed.tags).toEqual({
      shape: ['lib'],
      modality: [],
      task: [],
      'domain': [],
      industry: [],
    });
  });

  it('rejects an out-of-range personalRating', () => {
    expect(() => NotesSchema.parse({ personalRating: 0 })).toThrow();
    expect(() => NotesSchema.parse({ personalRating: 6 })).toThrow();
    expect(() => NotesSchema.parse({ personalRating: 2.5 })).toThrow();
  });

  it('rejects an invalid reviewStatus enum', () => {
    expect(() => NotesSchema.parse({ reviewStatus: 'unknown' })).toThrow();
  });

  it('rejects a malformed reference URL', () => {
    expect(() =>
      NotesSchema.parse({
        references: [{ label: 'docs', url: 'not-a-url' }],
      }),
    ).toThrow();
  });

  it('rejects an unknown tag dimension', () => {
    expect(() =>
      NotesSchema.parse({
        llmSuggestedTags: [
          // Cast to `unknown` first so we can poke in an invalid dimension
          // value (the TS compiler would otherwise reject the literal).
          { slug: 'lib', dimension: 'bogus', confidence: 0.9, rationale: 'x' } as unknown as {
            slug: string;
            dimension: 'shape' | 'modality' | 'task' | 'domain' | 'industry';
            confidence: number;
            rationale: string;
          },
        ],
      }),
    ).toThrow();
  });

  it('strips extra unknown fields (Zod default behavior)', () => {
    const parsed = NotesSchema.parse({
      tags: { shape: ['lib'] },
      unknownField: 'drop me',
    });
    expect(parsed.tags.shape).toEqual(['lib']);
    expect(parsed).not.toHaveProperty('unknownField');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  isNotesEmpty — the predicate that drives notes.md existence                */
/* ────────────────────────────────────────────────────────────────────────── */

describe('isNotesEmpty', () => {
  it('returns true for the all-defaults frontmatter with no body', () => {
    expect(isNotesEmpty(NotesSchema.parse({}), '')).toBe(true);
  });

  it('returns false when a tag is set in any dimension', () => {
    const notes = NotesSchema.parse({
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
    });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when personalRating is set', () => {
    const notes = NotesSchema.parse({ personalRating: 3 });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when reviewStatus is non-default', () => {
    const notes = NotesSchema.parse({ reviewStatus: 'reading' });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when priority is non-default', () => {
    const notes = NotesSchema.parse({ priority: 'P0' });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when confidence is non-default', () => {
    const notes = NotesSchema.parse({ confidence: 'high' });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when relatedRepos has entries', () => {
    const notes = NotesSchema.parse({ relatedRepos: ['x/y'] });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when references has entries', () => {
    const notes = NotesSchema.parse({
      references: [{ label: 'docs', url: 'https://example.com' }],
    });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when llmSuggestedTags is non-empty', () => {
    const notes = NotesSchema.parse({
      llmSuggestedTags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'x' }],
    });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when llmNeedsReview is true (even if other fields are default)', () => {
    const notes = NotesSchema.parse({ llmNeedsReview: true });
    expect(isNotesEmpty(notes, '')).toBe(false);
  });

  it('returns false when body is non-empty (even with default frontmatter)', () => {
    expect(isNotesEmpty(NotesSchema.parse({}), '## My take\nNotes here')).toBe(false);
  });

  it('returns true when body is whitespace-only', () => {
    expect(isNotesEmpty(NotesSchema.parse({}), '   \n  \n')).toBe(true);
  });
});
