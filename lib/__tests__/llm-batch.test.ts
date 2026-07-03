import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import { clearTaxonomyCache } from '../taxonomy';

/**
 * Mock the Anthropic SDK so tests can control what `batches.create`,
 * `batches.retrieve`, and `batches.results` return. The mock factory
 * captures the constructor options so we can assert on `apiKey`,
 * `baseURL`, `maxRetries` etc.
 */
const mocks = vi.hoisted(() => {
  const anthropicInstances: Array<{
    create: ReturnType<typeof vi.fn>;
    retrieve: ReturnType<typeof vi.fn>;
    results: ReturnType<typeof vi.fn>;
    __opts: unknown;
  }> = [];
  const Anthropic = vi.fn().mockImplementation((opts: unknown) => {
    const create = vi.fn();
    const retrieve = vi.fn();
    const results = vi.fn();
    const obj = { create, retrieve, results, __opts: opts };
    anthropicInstances.push(obj);
    return obj;
  });
  return { anthropicInstances, Anthropic };
});

vi.mock('@anthropic-ai/sdk', () => ({
  default: mocks.Anthropic,
}));

// `recordUsage` writes to disk; mock it so tests stay in-memory and we
// can assert on call count.
vi.mock('../llm-stats', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../llm-stats')>();
  return {
    ...actual,
    recordUsage: vi.fn().mockResolvedValue(undefined),
  };
});

// Stub `sleep` so `pollUntilEnded` doesn't actually wait.
vi.mock('../llm-batch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../llm-batch')>();
  return {
    ...actual,
    sleep: vi.fn().mockResolvedValue(undefined),
  };
});

import {
  buildBatchRequests,
  decodeBatchRow,
  decodeBatchResults,
  createBatchClient,
  type BatchRepoTarget,
} from '../llm-batch';
import { recordUsage } from '../llm-stats';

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
  - slug: retrieval
    dimension: task
    parent: null
    name: Retrieval
`;

let root: string;
let prevKey: string | undefined;
let prevAuthToken: string | undefined;
let prevBaseUrl: string | undefined;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `llm-batch-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), TAXONOMY_YAML, 'utf8');
  setRoot(root);
  clearTaxonomyCache();
  mocks.anthropicInstances.length = 0;
  mocks.Anthropic.mockClear();
  vi.mocked(recordUsage).mockClear();
  prevKey = process.env.ANTHROPIC_API_KEY;
  prevAuthToken = process.env.ANTHROPIC_AUTH_TOKEN;
  prevBaseUrl = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_API_KEY = 'test-batch-key';
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  delete process.env.ANTHROPIC_BASE_URL;
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = prevKey;
  if (prevAuthToken === undefined) delete process.env.ANTHROPIC_AUTH_TOKEN;
  else process.env.ANTHROPIC_AUTH_TOKEN = prevAuthToken;
  if (prevBaseUrl === undefined) delete process.env.ANTHROPIC_BASE_URL;
  else process.env.ANTHROPIC_BASE_URL = prevBaseUrl;
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  buildBatchRequests                                                        */
/* ────────────────────────────────────────────────────────────────────────── */

describe('buildBatchRequests', () => {
  it('produces one request per target with the slug as custom_id', () => {
    const targets: BatchRepoTarget[] = [
      {
        slug: 'facebook/react',
        input: { readme: 'r', topics: [], language: 'JS', description: 'd' },
      },
      {
        slug: 'vercel/next.js',
        input: { readme: 'r', topics: [], language: 'TS', description: 'd' },
      },
    ];
    const reqs = buildBatchRequests(
      targets.map((t) => ({ slug: t.slug, userPrompt: `prompt for ${t.slug}` })),
      'anthropic:claude-haiku-4-5',
      'SYSTEM',
    );
    expect(reqs).toHaveLength(2);
    expect(reqs[0].custom_id).toBe('facebook/react');
    expect(reqs[1].custom_id).toBe('vercel/next.js');
  });

  it('strips the vendor: prefix from the model string before sending', () => {
    const reqs = buildBatchRequests(
      [{ slug: 'a/b', userPrompt: 'p' }],
      'anthropic:claude-haiku-4-5',
      'SYS',
    );
    expect(reqs[0].params.model).toBe('claude-haiku-4-5');
  });

  it('passes the system prompt + per-target user prompt through unchanged', () => {
    const reqs = buildBatchRequests(
      [{ slug: 'a/b', userPrompt: 'USER PROMPT BODY' }],
      'claude-haiku-4-5',
      'SYSTEM PROMPT BODY',
    );
    expect(reqs[0].params.system).toEqual([{ type: 'text', text: 'SYSTEM PROMPT BODY' }]);
    expect(reqs[0].params.messages).toEqual([
      { role: 'user', content: 'USER PROMPT BODY' },
    ]);
  });

  it('embeds the structured-output JSON schema in output_config.format', () => {
    const reqs = buildBatchRequests(
      [{ slug: 'a/b', userPrompt: 'p' }],
      'claude-haiku-4-5',
      'SYS',
    );
    expect(reqs[0].params.output_config).toBeDefined();
    expect(reqs[0].params.output_config.format).toBeDefined();
    expect((reqs[0].params.output_config.format as Record<string, unknown>).type).toBe('object');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  decodeBatchRow                                                            */
/* ────────────────────────────────────────────────────────────────────────── */

describe('decodeBatchRow', () => {
  it('decodes a succeeded row with a valid SuggestTagsRawOutput', () => {
    const decoded = decodeBatchRow({
      custom_id: 'facebook/react',
      result: {
        type: 'succeeded',
        message: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
                needsReview: false,
              }),
            },
          ],
          usage: {
            input_tokens: 10,
            output_tokens: 20,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 5,
          },
        },
      },
    });
    expect(decoded.kind).toBe('ok');
    if (decoded.kind !== 'ok') return;
    expect(decoded.entry.slug).toBe('facebook/react');
    expect(decoded.entry.usage.inputTokens).toBe(10);
    expect(decoded.entry.usage.cacheReadTokens).toBe(5);
    expect(decoded.entry.usage.outputTokens).toBe(20);
    expect(decoded.entry.result.tags).toEqual([
      { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' },
    ]);
  });

  it('decodes a succeeded row when the model returned an empty tags array', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: {
        type: 'succeeded',
        message: {
          content: [{ type: 'text', text: JSON.stringify({ tags: [], needsReview: false }) }],
        },
      },
    });
    expect(decoded.kind).toBe('ok');
    if (decoded.kind !== 'ok') return;
    expect(decoded.entry.result.tags).toEqual([]);
    // needsReview follows the model + the low-confidence check, matching
    // `validateAndNormalize` in lib/llm.ts. An empty tag list with no
    // flagged suggestions → needsReview=false (the model said so).
    expect(decoded.entry.result.needsReview).toBe(false);
  });

  it('flags an errored result as dropped', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: { type: 'errored', error: { message: 'context_length_exceeded' } },
    });
    expect(decoded.kind).toBe('dropped');
    if (decoded.kind !== 'dropped') return;
    expect(decoded.reason).toContain('errored');
    expect(decoded.reason).toContain('context_length_exceeded');
  });

  it('flags a canceled result as dropped', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: { type: 'canceled' },
    });
    expect(decoded.kind).toBe('dropped');
    if (decoded.kind !== 'dropped') return;
    expect(decoded.reason).toBe('canceled');
  });

  it('flags an expired result as dropped', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: { type: 'expired' },
    });
    expect(decoded.kind).toBe('dropped');
    if (decoded.kind !== 'dropped') return;
    expect(decoded.reason).toBe('expired');
  });

  it('flags a succeeded row with unparseable JSON as dropped', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: {
        type: 'succeeded',
        message: {
          content: [{ type: 'text', text: 'this is not JSON' }],
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      },
    });
    expect(decoded.kind).toBe('dropped');
    if (decoded.kind !== 'dropped') return;
    expect(decoded.reason).toMatch(/JSON parse error/);
  });

  it('flags a succeeded row with no text content as dropped', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: {
        type: 'succeeded',
        message: {
          content: [{ type: 'tool_use', id: 'x', name: 'y', input: {} }],
        },
      },
    });
    expect(decoded.kind).toBe('dropped');
    if (decoded.kind !== 'dropped') return;
    expect(decoded.reason).toMatch(/empty text/);
  });

  it('normalizes confidence values into [0,1]', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: {
        type: 'succeeded',
        message: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                tags: [
                  { slug: 'lib', dimension: 'shape', confidence: 1.7, rationale: 'r' },
                  { slug: 'generation', dimension: 'task', confidence: -0.3, rationale: 'r' },
                ],
                needsReview: false,
              }),
            },
          ],
        },
      },
    });
    expect(decoded.kind).toBe('ok');
    if (decoded.kind !== 'ok') return;
    expect(decoded.entry.result.tags[0].confidence).toBe(1);
    expect(decoded.entry.result.tags[1].confidence).toBe(0);
  });

  it('truncates rationale to 280 chars', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: {
        type: 'succeeded',
        message: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                tags: [
                  {
                    slug: 'lib',
                    dimension: 'shape',
                    confidence: 0.9,
                    rationale: 'x'.repeat(500),
                  },
                ],
                needsReview: false,
              }),
            },
          ],
        },
      },
    });
    expect(decoded.kind).toBe('ok');
    if (decoded.kind !== 'ok') return;
    expect(decoded.entry.result.tags[0].rationale.length).toBe(280);
  });

  it('treats missing usage as zero (older SDK versions / mocked clients)', () => {
    const decoded = decodeBatchRow({
      custom_id: 'a/b',
      result: {
        type: 'succeeded',
        message: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
                needsReview: false,
              }),
            },
          ],
          // no `usage` field at all
        },
      },
    });
    expect(decoded.kind).toBe('ok');
    if (decoded.kind !== 'ok') return;
    expect(decoded.entry.usage).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  decodeBatchResults — taxonomy validation round-trip                        */
/* ────────────────────────────────────────────────────────────────────────── */

describe('decodeBatchResults', () => {
  it('keeps rows whose slugs exist in the taxonomy and drops the rest', async () => {
    const summary = await decodeBatchResults(
      [
        {
          custom_id: 'facebook/react',
          result: {
            type: 'succeeded',
            message: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
                    needsReview: false,
                  }),
                },
              ],
            },
          },
        },
        {
          custom_id: 'mystery/repo',
          result: {
            type: 'succeeded',
            message: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    tags: [
                      { slug: 'unknown-tag', dimension: 'shape', confidence: 0.9, rationale: 'r' },
                    ],
                    needsReview: false,
                  }),
                },
              ],
            },
          },
        },
      ],
      { succeeded: 2, errored: 0, canceled: 0, expired: 0, processing: 0 },
      'batch_test_abc',
      'anthropic:claude-haiku-4-5',
    );
    expect(summary.succeeded.map((s) => s.slug)).toEqual(['facebook/react']);
    expect(summary.dropped.map((d) => d.slug)).toEqual(['mystery/repo']);
    expect(summary.dropped[0].reason).toMatch(/taxonomy/);
  });

  it('drops a row whose ALL tags fail validation (even if the JSON parsed)', async () => {
    const summary = await decodeBatchResults(
      [
        {
          custom_id: 'a/b',
          result: {
            type: 'succeeded',
            message: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    tags: [{ slug: 'not-a-real-tag', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
                    needsReview: false,
                  }),
                },
              ],
            },
          },
        },
      ],
      { succeeded: 1, errored: 0, canceled: 0, expired: 0, processing: 0 },
      'batch_test_b',
      'anthropic:claude-haiku-4-5',
    );
    expect(summary.succeeded).toHaveLength(0);
    expect(summary.dropped).toHaveLength(1);
    expect(summary.dropped[0].reason).toMatch(/no tags survived/);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  createBatchClient                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

describe('createBatchClient', () => {
  it('throws when no API key is configured', () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    expect(() => createBatchClient()).toThrow(/ANTHROPIC_API_KEY/);
  });

  it('constructs an Anthropic client with the API key from env', () => {
    process.env.ANTHROPIC_API_KEY = 'env-key-123';
    createBatchClient();
    expect(mocks.Anthropic).toHaveBeenCalledTimes(1);
    const opts = mocks.Anthropic.mock.calls[0][0] as { apiKey: string; maxRetries: number };
    expect(opts.apiKey).toBe('env-key-123');
    // We want SOME retry budget on transient socket errors, but not
    // the SDK's default of 5 — the batch flow does its own polling.
    expect(opts.maxRetries).toBeLessThanOrEqual(3);
  });

  it('prefers ANTHROPIC_AUTH_TOKEN over ANTHROPIC_API_KEY (matches llm-provider convention)', () => {
    process.env.ANTHROPIC_API_KEY = 'fallback-key';
    process.env.ANTHROPIC_AUTH_TOKEN = 'auth-token-key';
    createBatchClient();
    const opts = mocks.Anthropic.mock.calls[0][0] as { apiKey: string };
    expect(opts.apiKey).toBe('auth-token-key');
  });

  it('forwards ANTHROPIC_BASE_URL when set', () => {
    process.env.ANTHROPIC_BASE_URL = 'https://gateway.example.com/v1';
    createBatchClient();
    const opts = mocks.Anthropic.mock.calls[0][0] as { baseURL?: string };
    expect(opts.baseURL).toBe('https://gateway.example.com/v1');
  });
});