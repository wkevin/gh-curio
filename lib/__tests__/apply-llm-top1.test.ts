import { describe, it, expect } from 'vitest';
import { applyLlmTop1, llmTop1Changed, type SuggestResult, type TagSuggestion } from '../llm';
import type { TagBuckets } from '../frontmatter';
import type { Dimension } from '../path';

function sug(over: Partial<TagSuggestion>): TagSuggestion {
  return {
    slug: 'lib',
    dimension: 'shape',
    confidence: 0.5,
    rationale: '',
    ...over,
  };
}

function buckets(over: Partial<TagBuckets> = {}): TagBuckets {
  return {
    shape: [],
    modality: [],
    task: [],
    'domain': [], industry: [],
    ...over,
  };
}

describe('applyLlmTop1', () => {
  it('applies top-1 per dim on an empty repo', () => {
    const suggestions: SuggestResult = {
      tags: [
        sug({ slug: 'lib', dimension: 'shape', confidence: 0.9 }),
        sug({ slug: 'text', dimension: 'modality', confidence: 0.7 }),
        sug({ slug: 'generation', dimension: 'task', confidence: 0.6 }),
      ],
      needsReview: false,
      dropped: [],
    };
    const out = applyLlmTop1(suggestions, buckets());
    expect(out).toEqual({
      shape: ['lib'],
      modality: ['text'],
      task: ['generation'],
      'domain': [], industry: [],
    });
  });

  it('does NOT apply to a dim the user has already filled', () => {
    const suggestions: SuggestResult = {
      tags: [sug({ slug: 'app', dimension: 'shape', confidence: 0.95 })],
      needsReview: false,
      dropped: [],
    };
    const current = buckets({ shape: ['lib'] });
    const out = applyLlmTop1(suggestions, current);
    expect(out.shape).toEqual(['lib']); // user wins
  });

  it('drops suggestions with confidence <= 0', () => {
    const suggestions: SuggestResult = {
      tags: [sug({ slug: 'lib', dimension: 'shape', confidence: 0 })],
      needsReview: false,
      dropped: [],
    };
    const out = applyLlmTop1(suggestions, buckets());
    expect(out.shape).toEqual([]);
  });

  it('picks the highest confidence per dim', () => {
    const suggestions: SuggestResult = {
      tags: [
        sug({ slug: 'lib', dimension: 'shape', confidence: 0.5 }),
        sug({ slug: 'framework', dimension: 'shape', confidence: 0.85 }),
      ],
      needsReview: false,
      dropped: [],
    };
    const out = applyLlmTop1(suggestions, buckets());
    expect(out.shape).toEqual(['framework']);
  });

  it('tie-break by lexicographic slug order (deterministic)', () => {
    const suggestions: SuggestResult = {
      tags: [
        sug({ slug: 'lib', dimension: 'shape', confidence: 0.7 }),
        sug({ slug: 'app', dimension: 'shape', confidence: 0.7 }),
      ],
      needsReview: false,
      dropped: [],
    };
    const out = applyLlmTop1(suggestions, buckets());
    expect(out.shape).toEqual(['app']); // 'app' < 'lib'
  });

  it('drops suggestions landing in hiddenDims', () => {
    const suggestions: SuggestResult = {
      tags: [
        sug({ slug: 'lib', dimension: 'shape', confidence: 0.9 }),
        sug({ slug: 'text', dimension: 'modality', confidence: 0.8 }),
      ],
      needsReview: false,
      dropped: [],
    };
    const hidden = new Set<Dimension>(['modality']);
    const out = applyLlmTop1(suggestions, buckets(), { hiddenDims: hidden });
    expect(out.shape).toEqual(['lib']);
    expect(out.modality).toEqual([]); // hidden → not applied
  });

  it('empty suggestion list → returns current buckets (no changes)', () => {
    const out = applyLlmTop1(
      { tags: [], needsReview: false, dropped: [] },
      buckets({ shape: ['lib'] }),
    );
    expect(out).toEqual(buckets({ shape: ['lib'] }));
  });

  it('handles a missing `tags` field on the SuggestResult defensively', () => {
    // The richer `SuggestResult` is permissive; we assert no throw
    // and a clean return regardless of input shape.
    const out = applyLlmTop1(
      { tags: undefined as unknown as TagSuggestion[], needsReview: false, dropped: [] },
      buckets(),
    );
    expect(out).toEqual(buckets());
  });
});

describe('llmTop1Changed', () => {
  it('false when before === after', () => {
    expect(
      llmTop1Changed(
        { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
        { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      ),
    ).toBe(false);
  });

  it('true when any dim differs', () => {
    expect(
      llmTop1Changed(
        { shape: [], modality: [], task: [], 'domain': [], industry: [] },
        { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      ),
    ).toBe(true);
  });

  it('true when order in a dim differs', () => {
    expect(
      llmTop1Changed(
        { shape: ['lib', 'app'], modality: [], task: [], 'domain': [], industry: [] },
        { shape: ['app', 'lib'], modality: [], task: [], 'domain': [], industry: [] },
      ),
    ).toBe(true);
  });
});
