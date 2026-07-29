import { describe, it, expect } from 'vitest';
import { rebucketTags } from '../tag-bucket-fix';
import type { Dimension } from '../tag-types';

const SLUG_TO_DIM: ReadonlyMap<string, Dimension> = new Map([
  ['s-ai/01-agent', 'shape'],
  ['s-ai/02-skill', 'shape'],
  ['d-ai/01-agent', 'domain'],
  ['m-multimodal', 'modality'],
  ['t-ai/02-rag', 'task'],
  ['i-finance/banking', 'industry'],
]);

describe('rebucketTags', () => {
  it('moves a tag from a wrong bucket to its canonical bucket', () => {
    const result = rebucketTags(
      { shape: ['d-ai/01-agent'], modality: [], task: [], domain: [], industry: [] },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([{ slug: 'd-ai/01-agent', fromDim: 'shape', toDim: 'domain' }]);
    expect(result.next).toEqual({
      shape: [],
      modality: [],
      task: [],
      domain: ['d-ai/01-agent'],
      industry: [],
    });
    expect(result.orphans).toEqual([]);
  });

  it('leaves a correctly-bucketed tag alone', () => {
    const result = rebucketTags(
      { shape: ['s-ai/01-agent'], modality: [], task: [], domain: [], industry: [] },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([]);
    expect(result.orphans).toEqual([]);
    expect(result.next.shape).toEqual(['s-ai/01-agent']);
  });

  it('preserves orphan tags in their current bucket', () => {
    const result = rebucketTags(
      { shape: ['ghost-tag'], modality: [], task: [], domain: [], industry: [] },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([]);
    expect(result.orphans).toEqual([{ slug: 'ghost-tag', dim: 'shape' }]);
    expect(result.next.shape).toEqual(['ghost-tag']);
  });

  it('dedupes the same slug across two buckets into the canonical bucket', () => {
    const result = rebucketTags(
      {
        shape: ['d-ai/01-agent'],
        modality: [],
        task: [],
        domain: ['d-ai/01-agent'],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.next.domain).toEqual(['d-ai/01-agent']);
    expect(result.next.shape).toEqual([]);
    expect(result.moves).toHaveLength(1);
    expect(result.moves[0]).toEqual({
      slug: 'd-ai/01-agent',
      fromDim: 'shape',
      toDim: 'domain',
    });
  });

  it('handles multiple dimensions in a single pass', () => {
    const result = rebucketTags(
      {
        shape: ['m-multimodal'],
        modality: [],
        task: [],
        domain: ['s-ai/01-agent'],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.moves).toHaveLength(2);
    expect(result.next).toEqual({
      shape: ['s-ai/01-agent'],
      modality: ['m-multimodal'],
      task: [],
      domain: [],
      industry: [],
    });
  });

  it('covers all five dimensions including industry', () => {
    const result = rebucketTags(
      {
        shape: ['i-finance/banking'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([
      { slug: 'i-finance/banking', fromDim: 'shape', toDim: 'industry' },
    ]);
    expect(result.next.industry).toEqual(['i-finance/banking']);
    expect(result.next.shape).toEqual([]);
  });

  it('preserves the original in-bucket order across a move', () => {
    const result = rebucketTags(
      {
        shape: ['s-ai/01-agent', 'd-ai/01-agent', 's-ai/02-skill'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.next.shape).toEqual(['s-ai/01-agent', 's-ai/02-skill']);
    expect(result.next.domain).toEqual(['d-ai/01-agent']);
  });

  it('returns empty moves / orphans when nothing is wrong', () => {
    const result = rebucketTags(
      {
        shape: ['s-ai/01-agent'],
        modality: ['m-multimodal'],
        task: ['t-ai/02-rag'],
        domain: ['d-ai/01-agent'],
        industry: ['i-finance/banking'],
      },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([]);
    expect(result.orphans).toEqual([]);
  });
});
