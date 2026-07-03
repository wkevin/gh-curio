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

import { suggestTags, enrichSuggestions, isLlmEnabled, LlmError } from '../llm';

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
  prevEnabled = process.env.CURIO_LLM_ENABLED;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  delete process.env.CURIO_LLM_ENABLED;
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = prevKey;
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
    const dims = ['shape', 'modality', 'task', 'domain-app'] as const;
    const tags = [];
    for (const dim of dims) {
      for (let i = 0; i < 25; i++) {
        tags.push({
          slug: `${dim}-tag-${i.toString().padStart(2, '0')}`,
          dimension: dim,
          parent: null,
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
  - id: domain-app
    name: Domain
    color: orange
tags:
${tags
  .map(
    (t) =>
      `  - slug: ${t.slug}\n    dimension: ${t.dimension}\n    parent: null\n    name: ${t.name}\n    description: ${t.description}`,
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
