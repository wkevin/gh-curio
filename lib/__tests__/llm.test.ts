import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot, repoDirPath, repoInfoPath, repoReadmePath } from '../path';
import { type Dimension } from '../tag-types';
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

import {
  suggestTags,
  enrichSuggestions,
  isLlmEnabled,
  LlmError,
  buildSuggestInputForSlug,
} from '../llm';
import { writeRepoInfo, writeRepoReadme } from '../repo-store';
import { type RepoInfo } from '../info-schema';

const TAXONOMY_YAML = `dimensions:
  - id: shape
    name: Shape
    color: blue
  - id: modality
    name: Modality
    color: purple
  - id: task
    name: Task
    color: green
dependencies:
  - when: { dim: shape, op: in, values: [lib, framework] }
    hide: [modality]
tags:
  - slug: lib
    dimension: shape
    name: Library
  - slug: app
    dimension: shape
    name: Application
  - slug: text
    dimension: modality
    name: Text
  - slug: generation
    dimension: task
    name: Generation
`;

let root: string;
let prevKey: string | undefined;
let prevToken: string | undefined;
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
  prevToken = process.env.ANTHROPIC_AUTH_TOKEN;
  prevEnabled = process.env.CURIO_LLM_ENABLED;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  // `providerHasKey()` accepts BOTH ANTHROPIC_API_KEY and ANTHROPIC_AUTH_TOKEN
  // (lib/llm.ts). Claude Code injects ANTHROPIC_AUTH_TOKEN into the ambient
  // environment, and lib/llm-config.ts merges ~/.claude/settings.json's env
  // into process.env at import time — so on a dev machine the token is always
  // present. Clear it, otherwise the "no key" cases below can't be reproduced.
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  delete process.env.CURIO_LLM_ENABLED;
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = prevKey;
  if (prevToken === undefined) delete process.env.ANTHROPIC_AUTH_TOKEN;
  else process.env.ANTHROPIC_AUTH_TOKEN = prevToken;
  if (prevEnabled === undefined) delete process.env.CURIO_LLM_ENABLED;
  else process.env.CURIO_LLM_ENABLED = prevEnabled;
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
    process.env.CURIO_LLM_ENABLED = 'false';
    expect(isLlmEnabled()).toBe(false);
  });
});

describe('suggestTags', () => {
  it('returns empty result with reason=empty-input when all signals are blank', async () => {
    const result = await suggestTags({
      readme: '',
      topics: [],
      language: null,
      description: '',
    });
    expect(result.tags).toEqual([]);
    expect(result.reason).toBe('empty-input');
    expect(mockCreate).not.toHaveBeenCalled();
  });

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

  it('drops suggestions in a dimension hidden by the current shape (IF-11-02)', async () => {
    // Preset rule: shape ∈ {lib, framework} hides `modality`. With shape=lib
    // applied, a modality suggestion must be dropped by the dependency layer
    // (before the taxonomy-membership check), while the shape/task tags stay.
    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            tags: [
              { slug: 'lib', dimension: 'shape', confidence: 0.95, rationale: 'A library' },
              { slug: 'text', dimension: 'modality', confidence: 0.9, rationale: 'violates hide rule' },
            ],
            needsReview: false,
          }),
        },
      ],
    });

    const result = await suggestTags({
      readme: '# Test\nA library',
      topics: [],
      language: 'TypeScript',
      description: 'A test repo',
      currentShape: ['lib'],
    });

    expect(result.tags.some((t) => t.dimension === 'modality')).toBe(false);
    expect(
      result.dropped.some(
        (d) => d.slug === 'text' && d.reason.includes('hidden by dependency rule'),
      ),
    ).toBe(true);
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
    const result = await suggestTags({ readme: 'r', topics: [], language: null, description: '' });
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
    const result = await suggestTags({ readme: 'r', topics: [], language: null, description: '' });
    expect(result.tags[0].rationale.length).toBe(280);
  });

  it('throws LlmError with category=invalid_response on bad JSON', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'not json' }],
    });
    const err = await suggestTags({
      readme: 'r',
      topics: [],
      language: null,
      description: '',
    }).then(
      () => null,
      (e) => e as LlmError,
    );
    expect(err).toBeInstanceOf(LlmError);
    expect(err?.category).toBe('invalid_response');
    expect(err?.message).toMatch(/invalid JSON/);
  });

  it('throws LlmError with category=rate_limit on 429', async () => {
    const sdkError = Object.assign(new Error('Rate limit exceeded'), { status: 429 });
    mockCreate.mockRejectedValue(sdkError);
    const err = await suggestTags({
      readme: 'r',
      topics: [],
      language: null,
      description: '',
    }).then(
      () => null,
      (e) => e as LlmError,
    );
    expect(err).toBeInstanceOf(LlmError);
    expect(err?.category).toBe('rate_limit');
    expect(err?.cause).toBe(sdkError);
  });

  it('throws LlmError with category=auth on 401', async () => {
    const sdkError = Object.assign(new Error('Invalid API key'), { status: 401 });
    mockCreate.mockRejectedValue(sdkError);
    const err = await suggestTags({
      readme: 'r',
      topics: [],
      language: null,
      description: '',
    }).then(
      () => null,
      (e) => e as LlmError,
    );
    expect(err).toBeInstanceOf(LlmError);
    expect(err?.category).toBe('auth');
    expect(err?.cause).toBe(sdkError);
  });

  it('scrubs tokens from the stderr JSON log when an LLM error is logged', async () => {
    // Capture whatever logLlmCall writes to stderr and assert no credential
    // leaks. We use a real-looking token-shaped string to make the assertion
    // obvious.
    const captured: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    // The Node.js type of `process.stderr.write` overloads on string vs
    // Uint8Array; in practice the dev-server log path uses strings. We type
    // our capture function as accepting strings only and stub the assignment
    // without the secondary Uint8Array overload — TS otherwise narrows the
    // declaration to the zero-arg form because we're overriding via the
    // bound `origWrite` reference (see lib/__tests__/llm-provider.test.ts
    // for the same pattern).
    process.stderr.write = ((chunk: string) => {
      captured.push(chunk);
      return true;
    }) as unknown as typeof process.stderr.write;
    try {
      const secret = 'sk-myrealtokenvalue1234567890abcdefgh';
      const sdkError = Object.assign(
        new Error(`Bad credentials at ${secret}`),
        { status: 401 },
      );
      mockCreate.mockRejectedValue(sdkError);
      await suggestTags({
        readme: 'r',
        topics: [],
        language: null,
        description: '',
      }).catch(() => {});
      const combined = captured.join('');
      expect(combined).toContain('[REDACTED:TOKEN]');
      expect(combined).not.toContain(secret);
    } finally {
      process.stderr.write = origWrite;
    }
  });

  it('throws LlmError with category=network on fetch failure', async () => {
    const netError = Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' });
    mockCreate.mockRejectedValue(netError);
    const err = await suggestTags({
      readme: 'r',
      topics: [],
      language: null,
      description: '',
    }).then(
      () => null,
      (e) => e as LlmError,
    );
    expect(err).toBeInstanceOf(LlmError);
    expect(err?.category).toBe('network');
    expect(err?.cause).toBe(netError);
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

    await suggestTags({ readme: 'r', topics: [], language: null, description: '' });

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

  it('includes repoTitle in the user prompt when provided', async () => {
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

    await suggestTags({
      readme: 'r',
      topics: [],
      language: 'TS',
      description: 'd',
      repoTitle: 'facebook/react',
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText = mockCreate.mock.calls[0][0].messages[0].content;
    expect(userText).toContain('Name: facebook/react');
  });

  it('includes star count in the user prompt when provided', async () => {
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

    await suggestTags({
      readme: 'r',
      topics: [],
      language: 'TS',
      description: 'd',
      stars: 7500,
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText = mockCreate.mock.calls[0][0].messages[0].content;
    expect(userText).toContain('7.5k stars');
  });

  it('includes license in the user prompt when provided', async () => {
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

    await suggestTags({
      readme: 'r',
      topics: [],
      language: 'TS',
      description: 'd',
      license: 'MIT',
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText = mockCreate.mock.calls[0][0].messages[0].content;
    expect(userText).toContain('License: MIT');
  });

  it('includes recency in the user prompt when pushedAt is recent', async () => {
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

    const pushedAt = new Date().toISOString();
    await suggestTags({
      readme: 'r',
      topics: [],
      language: 'TS',
      description: 'd',
      pushedAt,
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText = mockCreate.mock.calls[0][0].messages[0].content;
    expect(userText).toContain('actively maintained');
  });

  it('truncates README at section break (not mid-paragraph)', async () => {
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

    // Build a README > 4000 chars containing multiple `## ` headings so the
    // truncation algorithm can find a section break well past the halfway mark.
    // Each `## ` heading is preceded by a long paragraph so that a "paragraph
    // break" heuristic would also be available, and we verify the algorithm
    // picks the section break (ending with `## <something>`) instead of cutting
    // mid-paragraph.
    const longParagraph = 'lorem ipsum dolor sit amet. '.repeat(40); // ~1040 chars
    const headingA = '\n## Overview\nThis is the overview section.\n';
    const headingB = '\n## Installation\nThis is the installation section.\n';
    const headingC = '\n## Usage\nThis is the usage section.\n';
    const headingD = '\n## API\nThis is the API section.\n';
    const filler = longParagraph + headingA + longParagraph + headingB + longParagraph + headingC + longParagraph + headingD + longParagraph;
    expect(filler.length).toBeGreaterThan(4000);

    await suggestTags({
      readme: filler,
      topics: [],
      language: 'TS',
      description: 'd',
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;

    // Extract the README block between the """ fences. Use a greedy regex so
    // we capture the WHOLE block between the first and LAST """ (in case the
    // README itself contains triple-quotes — though here it doesn't).
    const match = userText.match(/"""\n([\s\S]*?)\n"""/);
    expect(match).not.toBeNull();
    const readmeBlock = match![1];

    // The block must end at a section break (`\n## <something>`), NOT mid-
    // paragraph. `truncateReadme` finds `lastIndexOf('\n## ')` and slices up
    // to that index, so the captured block either:
    //   (a) ends with the paragraph right before a `\n## ` heading, or
    //   (b) ends with a heading line itself (if the boundary landed on it).
    //
    // In either case, the end of the block must coincide with a `\n## `
    // boundary in the ORIGINAL input — i.e. the block ends with text that is
    // immediately followed by a `## ` heading in the source.
    expect(filler.length).toBeGreaterThan(4000);
    const remainder = filler.slice(readmeBlock.length);
    // The very next non-empty content after the truncated block must be the
    // start of a `## ` heading (the section break), not more paragraph text.
    expect(remainder.startsWith('\n## ')).toBe(true);
    // And the README must actually be truncated (shorter than the input).
    expect(readmeBlock.length).toBeLessThan(filler.length);
    // And it should be a meaningful chunk — well over the 2000-char midpoint
    // (i.e. the algorithm didn't cut at the first available break; it cut at
    // the LAST one in the window).
    expect(readmeBlock.length).toBeGreaterThan(2000);
  });

  it('shows topic list up to 20 entries', async () => {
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

    const topics = Array.from({ length: 25 }, (_, i) => `topic-${i + 1}`);
    await suggestTags({
      readme: 'r',
      topics,
      language: 'TS',
      description: 'd',
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText = mockCreate.mock.calls[0][0].messages[0].content;

    // Header reports the full count (25) so the model knows there are more
    // topics than it sees.
    expect(userText).toContain('Topics (25):');
    // First 20 topics are shown …
    for (let i = 1; i <= 20; i++) {
      expect(userText).toContain(`topic-${i}`);
    }
    // … and topics 21-25 are truncated.
    expect(userText).not.toContain('topic-21');
    expect(userText).not.toContain('topic-25');
  });

  it('truncates a 100-tag taxonomy to <= 80 tags in the prompt, evenly across dimensions', async () => {
    // Build a 100-tag taxonomy programmatically: 25 tags per dimension, each
    // with a unique slug and a kebab-case name. We then rewrite the tmp
    // taxonomy.yml with this content (setRoot() in beforeEach has already
    // pointed the loader at the tmp dir, so the live taxonomy reads from
    // here).
    const dims = ['shape', 'modality', 'task', 'domain', 'industry'] as const;
    const tags = [];
    for (const dim of dims) {
      for (let i = 0; i < 25; i++) {
        tags.push({
          slug: `${dim}-tag-${i.toString().padStart(2, '0')}`,
          dimension: dim,
          name: `${dim} tag ${i}`,
          description: `auto-generated ${dim} #${i}`,
        });
      }
    }
    const bigYaml = `dimensions:
  - id: shape
    name: Shape
    color: blue
  - id: modality
    name: Modality
    color: purple
  - id: task
    name: Task
    color: green
  - id: domain
    name: Domain
    color: orange
tags:
${tags
  .map(
    (t) =>
      `  - slug: ${t.slug}\n    dimension: ${t.dimension}\n    name: ${t.name}\n    description: ${t.description}`,
  )
  .join('\n')}
`;
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), bigYaml, 'utf8');
    clearTaxonomyCache();

    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            tags: [
              {
                slug: 'shape-tag-00',
                dimension: 'shape',
                confidence: 0.9,
                rationale: 'r',
              },
            ],
            needsReview: false,
          }),
        },
      ],
    });

    const result = await suggestTags({
      readme: 'r',
      topics: [],
      language: 'TS',
      description: 'd',
    });
    expect(result.skipped).toBeUndefined();
    expect(mockCreate).toHaveBeenCalledTimes(1);

    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;

    // Extract the taxonomy block (between the heading and the next `## `
    // heading). Cheap parse: split on the literal heading markers.
    const taxonomyHeader = '## Taxonomy (closed vocabulary — pick by exact slug)';
    const start = userText.indexOf(taxonomyHeader);
    expect(start).toBeGreaterThanOrEqual(0);
    const afterHeader = userText.slice(start + taxonomyHeader.length);
    // The next `## ` heading (Output section) terminates the taxonomy block.
    const end = afterHeader.indexOf('\n## ');
    const taxonomyBlock = end >= 0 ? afterHeader.slice(0, end) : afterHeader;

    // Count occurrences of each `### <dim>` heading to know which dims made it
    // into the prompt.
    const perDim = new Map<string, number>();
    for (const dim of dims) {
      // Each tag line is `  - <slug> — <name>` (or `    - <slug> — <name> (under <parent>)`).
      // Count unique slugs of this dimension that appear in the taxonomy block.
      const re = new RegExp(`(?:^|\\n)\\s*-?\\s*(${dim}-tag-\\d{2}) — `, 'g');
      const slugs = new Set<string>();
      for (let m; (m = re.exec(taxonomyBlock)) !== null; ) slugs.add(m[1]);
      perDim.set(dim, slugs.size);
    }

    // Every non-empty dimension in the source taxonomy must contribute >= 1
    // tag (no dimension dropped entirely).
    for (const dim of dims) {
      expect(perDim.get(dim) ?? 0, `dimension ${dim} should be non-empty`).toBeGreaterThan(0);
    }

    // The total tag count in the prompt must be <= MAX_TAGS_IN_PROMPT (80).
    let total = 0;
    for (const v of perDim.values()) total += v;
    expect(total).toBeLessThanOrEqual(80);
    // And we should hit the budget exactly (100 tags > 80 ⇒ truncation kicks in).
    expect(total).toBe(80);

    // Per-dimension quota is proportional: each dim had 25 tags of 100, so the
    // fair share is 80 * 25/100 = 20. Allow a small margin for rounding / the
    // leftover-distribution loop.
    for (const dim of dims) {
      const got = perDim.get(dim) ?? 0;
      expect(got, `dim ${dim} should be near its fair share of ~20`).toBeGreaterThanOrEqual(15);
      expect(got, `dim ${dim} should be near its fair share of ~20`).toBeLessThanOrEqual(25);
    }

    // The dropped tags should be a real subset (we can detect by sampling:
    // a slug like `shape-tag-24` exists in the source but should NOT all
    // necessarily be in the prompt). At minimum, the source has 25 slugs per
    // dim and the prompt has ~20 ⇒ at least 5 of the original 25 are
    // missing.
    const promptHasTag = (slug: string) =>
      new RegExp(`(?:^|\\n)\\s*-?\\s*${slug} — `).test(taxonomyBlock);
    const missing = tags.filter((t) => !promptHasTag(t.slug));
    expect(missing.length).toBeGreaterThan(0);
  });

  /* ────────────────────────────────────────────────────────────────────── */
  /*  MAX_TAGS_IN_PROMPT (M3-T5) sampling boundary coverage                 */
  /* ────────────────────────────────────────────────────────────────────── */
  //
  // The private `taxonomyForPrompt()` in `lib/llm.ts` keeps the prompt under
  // `MAX_TAGS_IN_PROMPT = 80` by sampling evenly across dimensions. The test
  // above covers the headline "100 → 80" case; the tests below pin down the
  // boundary, the small-vocab pass-through, the empty-dim path, and the
  // heavy-imbalance path. We assert on the rendered user prompt because
  // `taxonomyForPrompt` is intentionally not exported.

  /**
   * Build a programmatic taxonomy YAML for a given per-dimension tag count map
   * and write it to the test root's `data/taxonomy.yml`, then clear the loader
   * cache so the next `listTags()` sees the new file.
   */
  async function writeTaxonomy(
    counts: Record<'shape' | 'modality' | 'task' | 'domain' | 'industry', number>,
  ): Promise<void> {
    const dims = Object.keys(counts) as Array<keyof typeof counts>;
    const tagLines: string[] = [];
    for (const dim of dims) {
      for (let i = 0; i < counts[dim]; i++) {
        tagLines.push(
          `  - slug: ${dim}-${i}\n    dimension: ${dim}\n    name: ${dim} ${i}`,
        );
      }
    }
    const yaml = `dimensions:
  - id: shape
    name: Shape
    color: blue
  - id: modality
    name: Modality
    color: purple
  - id: task
    name: Task
    color: green
  - id: domain
    name: Domain
    color: orange
tags:
${tagLines.join('\n')}
`;
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), yaml, 'utf8');
    clearTaxonomyCache();
  }

  /** Extract the taxonomy block from the rendered user prompt. */
  function extractTaxonomyBlock(userText: string): string {
    const header = '## Taxonomy (closed vocabulary — pick by exact slug)';
    const start = userText.indexOf(header);
    expect(start, 'taxonomy header must be present').toBeGreaterThanOrEqual(0);
    const afterHeader = userText.slice(start + header.length);
    const end = afterHeader.indexOf('\n## ');
    return end >= 0 ? afterHeader.slice(0, end) : afterHeader;
  }

  /** Count distinct slugs of a given dimension that appear in the taxonomy block. */
  function countDimSlugs(block: string, dim: string): number {
    const re = new RegExp(`(?:^|\\n)\\s*-?\\s*(${dim}-\\d+) — `, 'g');
    const slugs = new Set<string>();
    for (let m; (m = re.exec(block)) !== null; ) slugs.add(m[1]);
    return slugs.size;
  }

  /** Stub the LLM call so `suggestTags()` reaches the prompt-assembly branch. */
  function stubSuccessfulLlm(): void {
    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            tags: [{ slug: 'shape-0', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
            needsReview: false,
          }),
        },
      ],
    });
  }

  it('passes through a small taxonomy (< 80 tags) without sampling', async () => {
    // 4 tags total — one per dimension. The whole taxonomy should land in the
    // prompt verbatim (no sampling, no quota math).
    await writeTaxonomy({ shape: 1, modality: 1, task: 1, 'domain': 1, industry: 0 });
    stubSuccessfulLlm();

    await suggestTags({ readme: 'r', topics: [], language: 'TS', description: 'd' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;
    for (const slug of ['shape-0', 'modality-0', 'task-0', 'domain-0']) {
      expect(userText, `slug ${slug} should appear in the prompt`).toContain(`${slug} —`);
    }
  });

  it('passes through 79 tags (just under threshold) without sampling', async () => {
    // 79 = MAX_TAGS_IN_PROMPT - 1. The `<= MAX_TAGS_IN_PROMPT` branch should
    // hand every tag to the prompt unchanged.
    await writeTaxonomy({ shape: 20, modality: 20, task: 20, 'domain': 19, industry: 0 });
    stubSuccessfulLlm();

    await suggestTags({ readme: 'r', topics: [], language: 'TS', description: 'd' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;
    const block = extractTaxonomyBlock(userText);

    expect(countDimSlugs(block, 'shape')).toBe(20);
    expect(countDimSlugs(block, 'modality')).toBe(20);
    expect(countDimSlugs(block, 'task')).toBe(20);
    expect(countDimSlugs(block, 'domain')).toBe(19);
  });

  it('does not sample at exactly 80 tags (boundary inclusive)', async () => {
    // The branch is `if (total <= MAX_TAGS_IN_PROMPT)`, so 80 is a pass-through.
    // Pin this down so a future off-by-one (e.g. `<` instead of `<=`) shows up.
    await writeTaxonomy({ shape: 20, modality: 20, task: 20, 'domain': 20, industry: 0 });
    stubSuccessfulLlm();

    await suggestTags({ readme: 'r', topics: [], language: 'TS', description: 'd' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;
    const block = extractTaxonomyBlock(userText);

    expect(countDimSlugs(block, 'shape')).toBe(20);
    expect(countDimSlugs(block, 'modality')).toBe(20);
    expect(countDimSlugs(block, 'task')).toBe(20);
    expect(countDimSlugs(block, 'domain')).toBe(20);
  });

  it('samples to <= 80 for 81 tags (just over threshold)', async () => {
    // 81 triggers the sampling path. Per-dim quotas are computed via
    // `floor((dim_size / total) * 80)` then leftover is distributed.
    await writeTaxonomy({ shape: 21, modality: 20, task: 20, 'domain': 20, industry: 0 });
    stubSuccessfulLlm();

    await suggestTags({ readme: 'r', topics: [], language: 'TS', description: 'd' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;
    const block = extractTaxonomyBlock(userText);

    let total = 0;
    for (const dim of ['shape', 'modality', 'task', 'domain'] as const) {
      const got = countDimSlugs(block, dim);
      total += got;
      expect(got, `dim ${dim} should be non-empty`).toBeGreaterThan(0);
    }
    // Cap honored.
    expect(total).toBeLessThanOrEqual(80);
    // No dim swallows the budget alone (the "minimum 1" rule combined with the
    // share-based initial quota keeps the per-dim slice bounded).
    for (const dim of ['shape', 'modality', 'task', 'domain', 'industry'] as const) {
      expect(countDimSlugs(block, dim)).toBeLessThanOrEqual(80);
    }
  });

  it('skips empty dimensions (no slot allocated, dim absent from prompt)', async () => {
    // shape has 0 tags. The nonEmpty filter must drop it before quota math
    // runs, so its section is never rendered (renderTaxonomySections returns
    // `null` for empty dim lists and `filter(Boolean)` drops them).
    await writeTaxonomy({ shape: 0, modality: 30, task: 30, 'domain': 30, industry: 0 });
    stubSuccessfulLlm();

    await suggestTags({ readme: 'r', topics: [], language: 'TS', description: 'd' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;
    const block = extractTaxonomyBlock(userText);

    // No `shape-N` slug should appear — neither as a tag line nor as a section.
    expect(countDimSlugs(block, 'shape')).toBe(0);
    // And the empty-dim heading itself must not be rendered.
    expect(block).not.toMatch(/^### shape\s*$/m);

    // The other three dims absorb the whole 80-slot budget.
    let total = 0;
    for (const dim of ['modality', 'task', 'domain'] as const) {
      const got = countDimSlugs(block, dim);
      total += got;
      expect(got, `dim ${dim} should be non-empty`).toBeGreaterThan(0);
    }
    expect(total).toBeLessThanOrEqual(80);
  });

  it('caps per-dimension quota under heavy imbalance (one dim dominates)', async () => {
    // shape has 70 of 90 tags. shape should get the largest slice, but
    // sampling must keep the cap (≤ 70 — its own source size) and the global
    // cap (≤ 80). All four dims must still be represented so the model has
    // coverage across the taxonomy.
    await writeTaxonomy({ shape: 70, modality: 10, task: 5, 'domain': 5, industry: 0 });
    stubSuccessfulLlm();

    await suggestTags({ readme: 'r', topics: [], language: 'TS', description: 'd' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;
    const block = extractTaxonomyBlock(userText);

    const perDim: Record<Dimension, number> = {
      shape: countDimSlugs(block, 'shape'),
      modality: countDimSlugs(block, 'modality'),
      task: countDimSlugs(block, 'task'),
      'domain': countDimSlugs(block, 'domain'),
      industry: countDimSlugs(block, 'industry'),
    };

    // shape is dominant in source (70/90 ≈ 78%) so it must dominate the prompt
    // too — but bounded by its own source size and the global 80-slot cap.
    expect(perDim.shape).toBeGreaterThan(50);
    expect(perDim.shape).toBeLessThanOrEqual(70);

    // No dim gets zero — sampling must keep every non-empty dim represented.
    for (const dim of ['shape', 'modality', 'task', 'domain'] as const) {
      expect(perDim[dim], `dim ${dim} should be non-empty`).toBeGreaterThan(0);
    }

    // Global cap honored.
    const total = perDim.shape + perDim.modality + perDim.task + perDim['domain'];
    expect(total).toBeLessThanOrEqual(80);
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  buildSuggestInputForSlug (M11-T2) — on-disk readme path                */
/* ────────────────────────────────────────────────────────────────────── */

/**
 * M11-T2: the LLM tagger's README input now comes from
 * `<slug>/readme.md` (the full file), not from a frontmatter seed. The
 * `buildSuggestInputForSlug` helper is the central piece of that
 * contract — these tests pin it down so a future refactor can't
 * silently regress the smart-tagger.
 */
describe('buildSuggestInputForSlug (M11-T2)', () => {
  // A 50KB README — large enough that any accidental 2KB truncation
  // would be obvious in the assertion.
  const bigReadme = 'A'.repeat(50 * 1024);

  function makeInfo(over: Partial<RepoInfo> = {}): RepoInfo {
    return {
      slug: 'facebook/react',
      url: 'https://github.com/facebook/react',
      title: 'react',
      description: 'A JS library for building UIs',
      stars: 1000,
      forks: 200,
      watchers: 50,
      openIssues: 5,
      defaultBranch: 'main',
      language: 'JavaScript',
      languages: { JavaScript: 1000 },
      license: 'MIT',
      createdAt: '2013-05-24T00:00:00Z',
      pushedAt: '2025-01-01T00:00:00Z',
      sizeKB: 0,
      topics: ['ui', 'framework'],
      ...over,
    };
  }

  it('reads the full readme.md into the prompt (no 2KB truncation)', async () => {
    // Set up `<slug>/info.json` + `<slug>/readme.md` on disk. The README
    // is 50KB — the legacy ≤2KB seed would clip it to "AAAA..." (2048
    // chars). The M11-T2 contract is "full file", so the prompt must
    // see the entire 50KB.
    await fs.mkdir(repoDirPath({ owner: 'facebook', name: 'react' }), { recursive: true });
    await writeRepoInfo('facebook/react', makeInfo());
    await writeRepoReadme('facebook/react', bigReadme);

    const input = await buildSuggestInputForSlug('facebook/react');
    // The full readme must be in the input — no truncation.
    expect(input.readme.length).toBe(bigReadme.length);
    expect(input.readme).toBe(bigReadme);
  });

  it('falls back to description + topics when readme.md is missing', async () => {
    // Only `info.json` on disk, no `readme.md`. The fallback must
    // synthesize a readme-like string from `info.json`'s description
    // + topics so the LLM still has SOMETHING to classify (and
    // `isEmptyInput()` does not short-circuit to "empty-input").
    await fs.mkdir(repoDirPath({ owner: 'facebook', name: 'react' }), { recursive: true });
    await writeRepoInfo(
      'facebook/react',
      makeInfo({
        description: 'A library for building UIs',
        topics: ['ui', 'framework'],
      }),
    );
    // No writeRepoReadme call — `readme.md` stays absent.

    const input = await buildSuggestInputForSlug('facebook/react');
    expect(input.readme).toContain('A library for building UIs');
    expect(input.readme).toContain('Topics:');
    expect(input.readme).toContain('ui');
    expect(input.readme).toContain('framework');
    // And the standard fields must still come from `info.json`.
    expect(input.topics).toEqual(['ui', 'framework']);
    expect(input.language).toBe('JavaScript');
    expect(input.description).toBe('A library for building UIs');
  });

  it('uses the fresh meta fallback when readme.md is missing (cold-fetch add path)', async () => {
    // No `readme.md` on disk yet, BUT the action just fetched a fresh
    // README in memory. `buildSuggestInputForSlug(slug, freshMeta)` must
    // prefer the fresh in-memory readme over the description+topics
    // fallback — otherwise the LLM would never see the full README on
    // a brand-new add (the write happens after the LLM call).
    const freshReadme = 'freshly fetched README from GitHub';
    const input = await buildSuggestInputForSlug('facebook/react', {
      readme: freshReadme,
      topics: ['fresh'],
      language: 'Rust',
      description: 'fresh desc',
    });
    expect(input.readme).toBe(freshReadme);
  });

  it('returns an empty input when the slug does not exist on disk', async () => {
    // No `info.json`, no `readme.md`. The helper must surface an empty
    // payload rather than throwing — the caller (`suggestTags`) will
    // short-circuit on `isEmptyInput()` and return a
    // `reason: 'empty-input'` result.
    const input = await buildSuggestInputForSlug('nope/missing');
    expect(input.readme).toBe('');
    expect(input.topics).toEqual([]);
    expect(input.language).toBeNull();
    expect(input.description).toBe('');
  });

  it('feeds the full readme into the suggestTags prompt (integration smoke)', async () => {
    // End-to-end: the readme on disk flows through buildSuggestInputForSlug
    // → suggestTags → the actual prompt the model sees. The legacy
    // ≤2KB seed would have clipped a 50KB README to its first 2048 chars
    // long before it ever reached the prompt. M11-T2 lifts that cap
    // — the prompt assembly can now see up to README_MAX_CHARS (4000
    // chars in `lib/llm.ts`) of the body, which is the LLM-side safety
    // net. We assert the body in the prompt is at LEAST 2048 chars (the
    // old cap) — i.e. the readme is no longer cut down to 2KB before
    // the prompt-building step.
    await fs.mkdir(repoDirPath({ owner: 'facebook', name: 'react' }), { recursive: true });
    await writeRepoInfo('facebook/react', makeInfo());
    await writeRepoReadme('facebook/react', bigReadme);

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

    const input = await buildSuggestInputForSlug('facebook/react');
    await suggestTags(input);

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const userText: string = mockCreate.mock.calls[0][0].messages[0].content;
    const match = userText.match(/"""\n([\s\S]*?)\n"""/);
    expect(match).not.toBeNull();
    // The body inside the fences must be larger than the legacy 2KB
    // cap. M11-T2's input assembly gives the LLM up to 4000 chars
    // (truncated at the last section break in `truncateReadme`); a
    // 50KB README of pure `A`s has no section break, so the hard cut
    // lands at exactly README_MAX_CHARS.
    expect(match![1].length).toBeGreaterThan(2048);
    // The "smart-truncated" header in the prompt now reports the new
    // 4000-char window, NOT the legacy 2000-char one. Pin that down.
    expect(userText).toContain('first 4000 chars');
    expect(userText).not.toContain('first 2000 chars');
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
