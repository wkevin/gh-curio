import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import { clearTaxonomyCache } from '../taxonomy';

// Mock the Anthropic SDK BEFORE importing llm
const mockCreate = vi.fn();
vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      messages: { create: mockCreate },
    })),
  };
});

import { suggestTags, enrichSuggestions, isLlmEnabled } from '../llm';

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
  - slug: app
    dimension: shape
    parent: null
    name: Application
  - slug: generation
    dimension: task
    parent: null
    name: Generation
`;

let root: string;
let prevKey: string | undefined;
let prevEnabled: string | undefined;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `llm-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), TAXONOMY_YAML, 'utf8');
  setRoot(root);
  clearTaxonomyCache();
  mockCreate.mockReset();
  prevKey = process.env.ANTHROPIC_API_KEY;
  prevEnabled = process.env.GALLAY_LLM_ENABLED;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  delete process.env.GALLAY_LLM_ENABLED;
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = prevKey;
  if (prevEnabled === undefined) delete process.env.GALLAY_LLM_ENABLED;
  else process.env.GALLAY_LLM_ENABLED = prevEnabled;
});

describe('isLlmEnabled', () => {
  it('returns true when key is set', () => {
    process.env.ANTHROPIC_API_KEY = 'k';
    expect(isLlmEnabled()).toBe(true);
  });

  it('returns false when key is missing', () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect(isLlmEnabled()).toBe(false);
  });

  it('returns false when explicitly disabled', () => {
    process.env.ANTHROPIC_API_KEY = 'k';
    process.env.GALLAY_LLM_ENABLED = 'false';
    expect(isLlmEnabled()).toBe(false);
  });
});

describe('suggestTags', () => {
  it('returns skipped result when no API key', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const result = await suggestTags({
      readme: '...',
      topics: [],
      language: 'JS',
      description: '...',
    });
    expect(result.skipped).toBe(true);
    expect(result.tags).toHaveLength(0);
  });

  it('parses a valid LLM response and filters to the live taxonomy', async () => {
    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            tags: [
              { slug: 'lib', dimension: 'shape', confidence: 0.95, rationale: 'A library' },
              { slug: 'generation', dimension: 'task', confidence: 0.5, rationale: 'It generates stuff' },
              { slug: 'nonexistent', dimension: 'shape', confidence: 0.9, rationale: 'Should be dropped' },
              { slug: 'lib', dimension: 'wrong-dim', confidence: 0.9, rationale: 'Wrong dim' },
            ],
            needsReview: false,
          }),
        },
      ],
    });

    const result = await suggestTags({
      readme: '# Test\nA library that generates things',
      topics: ['codegen'],
      language: 'TypeScript',
      description: 'A test repo',
    });

    expect(result.skipped).toBeUndefined();
    // `lib` (shape) and `generation` (task) kept; `nonexistent` and wrong-dim dropped.
    expect(result.tags.map((t) => t.slug).sort()).toEqual(['generation', 'lib']);
    expect(result.dropped.some((d) => d.slug === 'nonexistent')).toBe(true);
    expect(result.dropped.some((d) => d.reason.includes('dimension'))).toBe(true);
    // One low-confidence (0.5 < 0.6) → needsReview true
    expect(result.needsReview).toBe(true);
  });

  it('clamps confidence to [0,1]', async () => {
    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            tags: [{ slug: 'lib', dimension: 'shape', confidence: 1.5, rationale: 'overflow' }],
            needsReview: false,
          }),
        },
      ],
    });
    const result = await suggestTags({ readme: '', topics: [], language: null, description: '' });
    expect(result.tags[0].confidence).toBe(1);
  });

  it('truncates rationale to 280 chars', async () => {
    const longRationale = 'x'.repeat(500);
    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: longRationale }],
            needsReview: false,
          }),
        },
      ],
    });
    const result = await suggestTags({ readme: '', topics: [], language: null, description: '' });
    expect(result.tags[0].rationale.length).toBe(280);
  });

  it('throws if LLM returns invalid JSON', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'not json' }],
    });
    await expect(
      suggestTags({ readme: '', topics: [], language: null, description: '' }),
    ).rejects.toThrow(/invalid JSON/);
  });

  it('passes the closed taxonomy to the prompt (enum enforced server-side via validateTagExists)', async () => {
    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
            needsReview: false,
          }),
        },
      ],
    });

    await suggestTags({ readme: '', topics: [], language: null, description: '' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const call = mockCreate.mock.calls[0][0];
    // The user prompt must include the taxonomy
    const userText = call.messages[0].content;
    expect(userText).toContain('lib');
    expect(userText).toContain('generation');
    // The system prompt must declare the closed-vocabulary rule
    expect(call.system[0].text).toContain('PROVIDED taxonomy');
    // output_config.format must be set
    expect(call.output_config.format).toBeDefined();
  });
});

describe('enrichSuggestions', () => {
  it('joins raw suggestions with taxonomy name + description', async () => {
    const enriched = await enrichSuggestions([
      { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' },
      { slug: 'generation', dimension: 'task', confidence: 0.7, rationale: 'r' },
    ]);
    expect(enriched).toHaveLength(2);
    expect(enriched[0]).toMatchObject({
      slug: 'lib',
      dimension: 'shape',
      name: 'Library',
      confidence: 0.9,
    });
    expect(enriched[1]).toMatchObject({
      slug: 'generation',
      dimension: 'task',
      name: 'Generation',
    });
  });

  it('drops entries whose slug is no longer in the taxonomy', async () => {
    const enriched = await enrichSuggestions([
      { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' },
      { slug: 'archived-slug', dimension: 'shape', confidence: 0.9, rationale: 'r' },
    ]);
    expect(enriched).toHaveLength(1);
    expect(enriched[0].slug).toBe('lib');
  });

  it('returns an empty array for an empty input', async () => {
    expect(await enrichSuggestions([])).toEqual([]);
  });
});
