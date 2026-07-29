/**
 * JSON schemas for Anthropic structured outputs.
 *
 * Reference: https://docs.anthropic.com/en/build-with-claude/structured-outputs
 *
 * Rules we follow:
 * - `additionalProperties: false` on every object.
 * - `enum` is the source of truth for closed vocabularies.
 * - Numeric ranges and string lengths are NOT enforced at the API layer;
 *   we validate them on the client (see `lib/llm.ts`).
 * - The schema is exported as `as const` so the SDK can use it directly.
 */

import type { Dimension } from './path';

export const DIMENSIONS = ['shape', 'modality', 'task', 'domain', 'industry'] as const satisfies readonly Dimension[];

/**
 * Output schema for `suggestTags()` — a list of `{slug, dimension, confidence, rationale}`
 * entries. The `slug` and `dimension` together form a closed vocabulary reference
 * to `data/taxonomy.yml`; we double-check on the client.
 */
export const SUGGEST_TAGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tags: {
      type: 'array',
      minItems: 1,
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          slug: {
            type: 'string',
            description: 'A slug from the provided taxonomy (kebab-case).',
          },
          dimension: {
            type: 'string',
            enum: [...DIMENSIONS],
          },
          confidence: {
            type: 'number',
            description: 'Confidence in [0,1]. < 0.6 flags the suggestion for human review.',
          },
          rationale: {
            type: 'string',
            description: 'A short reason (< 280 chars) explaining why this tag fits.',
          },
        },
        required: ['slug', 'dimension', 'confidence', 'rationale'],
      },
    },
    needsReview: {
      type: 'boolean',
      description:
        'True if any tag is low-confidence OR the README is ambiguous. UI should show a warning.',
    },
  },
  required: ['tags', 'needsReview'],
} as const;

export type SuggestTagsRawOutput = {
  tags: Array<{
    slug: string;
    dimension: string;
    confidence: number;
    rationale: string;
  }>;
  needsReview: boolean;
};
