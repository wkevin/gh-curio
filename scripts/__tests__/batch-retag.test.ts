import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../../lib/path';
import { clearTaxonomyCache } from '../../lib/taxonomy';
import type { RepoFrontmatter } from '../../lib/frontmatter';
import type { BatchRunSummary } from '../../lib/llm-batch';

/**
 * Mock `lib/repo-store` so we can drive `main()` with a deterministic
 * fixture list. The CLI's `selectTargetsToRetag` / `writeBackResults` are
 * tested separately (pure functions), so this mock just returns the
 * fixture and lets `writeBackResults` run unmocked against the disk.
 */
const fixtureState: { repos: RepoFrontmatter[] } = { repos: [] };
vi.mock('../../lib/repo-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/repo-store')>();
  return {
    ...actual,
    readAllFullFrontmatter: async () => fixtureState.repos,
    listRepos: async () => [],
    // patchRepo hits the real disk via withFileLock; tests run against
    // a tmpdir anyway so we let it through.
  };
});

import {
  selectTargetsToRetag,
  needsRetag,
  writeBackResults,
  parseArgs,
  main,
} from '../batch-retag';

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
`;

let root: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `batch-retag-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.mkdir(path.join(root, 'repos'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), TAXONOMY_YAML, 'utf8');
  setRoot(root);
  clearTaxonomyCache();
  fixtureState.repos = [];
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

/** Build a minimal RepoFrontmatter for tests. Defaults are tuned so
 *  `needsRetag() === true` — callers override the field that should
 *  disqualify the repo. */
function makeRepo(overrides: Partial<RepoFrontmatter> = {}): RepoFrontmatter {
  return {
    slug: 'facebook/react',
    url: 'https://github.com/facebook/react',
    title: 'React',
    description: 'A JS library',
    stars: 0,
    forks: 0,
    watchers: 0,
    openIssues: 0,
    defaultBranch: 'main',
    language: 'JavaScript',
    languages: {},
    license: null,
    createdAt: '',
    pushedAt: '',
    fetchedAt: '',
    sizeKB: 0,
    topics: [],
    readme: '# React\nA JavaScript library for building user interfaces.',
    tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    personalRating: null,
    relatedRepos: [],
    references: [],
    ...overrides,
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  needsRetag                                                                */
/* ────────────────────────────────────────────────────────────────────────── */

describe('needsRetag', () => {
  it('returns true for a repo with empty tags + empty llmSuggestedTags + non-empty readme', () => {
    expect(needsRetag(makeRepo())).toBe(true);
  });

  it('returns false when the user has curated any tag in any bucket', () => {
    expect(
      needsRetag(makeRepo({ tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] } })),
    ).toBe(false);
  });

  it('returns false when there are already llmSuggestedTags from a prior run', () => {
    expect(
      needsRetag(
        makeRepo({
          llmSuggestedTags: [
            { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' },
          ],
        }),
      ),
    ).toBe(false);
  });

  it('returns false when the repo has no signal at all (no readme, no description, no topics)', () => {
    expect(
      needsRetag(makeRepo({ readme: '', description: '', topics: [] })),
    ).toBe(false);
  });

  it('returns true when only the topics are populated (no readme, no description)', () => {
    expect(needsRetag(makeRepo({ readme: '', description: '', topics: ['cli'] }))).toBe(true);
  });

  it('returns true when only the description is populated', () => {
    expect(needsRetag(makeRepo({ readme: '', description: 'short desc', topics: [] }))).toBe(true);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  selectTargetsToRetag                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

describe('selectTargetsToRetag', () => {
  it('returns BatchRepoTarget for every repo that needs retagging', () => {
    fixtureState.repos = [
      makeRepo({ slug: 'a/b' }),
      makeRepo({ slug: 'c/d' }),
    ];
    const out = selectTargetsToRetag(fixtureState.repos);
    expect(out.map((t) => t.slug)).toEqual(['a/b', 'c/d']);
    expect(out[0].input.repoTitle).toBeDefined();
    expect(out[0].input.readme).toContain('React');
  });

  it('skips repos that are already curated', () => {
    fixtureState.repos = [
      makeRepo({ slug: 'a/b' }),
      makeRepo({
        slug: 'c/d',
        tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      }),
    ];
    const out = selectTargetsToRetag(fixtureState.repos);
    expect(out.map((t) => t.slug)).toEqual(['a/b']);
  });

  it('returns an empty array when there are no repos at all', () => {
    expect(selectTargetsToRetag([])).toEqual([]);
  });

  it('preserves the upstream order (does not sort)', () => {
    fixtureState.repos = [
      makeRepo({ slug: 'zzz/last' }),
      makeRepo({ slug: 'aaa/first' }),
      makeRepo({ slug: 'mmm/middle' }),
    ];
    const out = selectTargetsToRetag(fixtureState.repos);
    expect(out.map((t) => t.slug)).toEqual(['zzz/last', 'aaa/first', 'mmm/middle']);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  writeBackResults                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

describe('writeBackResults', () => {
  it('writes llmSuggestedTags + llmNeedsReview=true to disk', async () => {
    // Seed a repo MD on disk via the standard repo-store helper so we
    // get the same atomic-write + frontmatter format the app uses.
    const { upsertRepo } = await import('../../lib/repo-store');
    await upsertRepo(
      {
        url: 'https://github.com/facebook/react',
        tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      },
      '',
    );

    const { written } = await writeBackResults([
      {
        slug: 'facebook/react',
        tags: [
          { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'looks like a lib' },
        ],
      },
    ]);
    expect(written).toEqual(['facebook/react']);

    const onDisk = await fs.readFile(
      path.join(root, 'repos', 'facebook__react', 'notes.md'),
      'utf8',
    );
    expect(onDisk).toContain('llmSuggestedTags');
    expect(onDisk).toContain('llmNeedsReview: true');
    expect(onDisk).toContain('slug: lib');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  parseArgs                                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

describe('parseArgs', () => {
  it('parses --dry-run', () => {
    expect(parseArgs(['--dry-run'])).toEqual({ dryRun: true });
  });

  it('parses --limit N', () => {
    expect(parseArgs(['--limit', '5'])).toEqual({ dryRun: false, limit: 5 });
  });

  it('parses --limit=N (equals form)', () => {
    expect(parseArgs(['--limit=10'])).toEqual({ dryRun: false, limit: 10 });
  });

  it('parses both flags together', () => {
    expect(parseArgs(['--limit', '3', '--dry-run'])).toEqual({ dryRun: true, limit: 3 });
  });

  it('rejects a non-integer --limit', () => {
    expect(() => parseArgs(['--limit', 'abc'])).toThrow(/positive integer/);
  });

  it('rejects a negative --limit', () => {
    expect(() => parseArgs(['--limit=-5'])).toThrow(/positive integer/);
  });

  it('rejects an unknown flag (so typos fail loudly)', () => {
    expect(() => parseArgs(['--dryrun'])).toThrow(/Unknown argument/);
  });

  it('returns empty defaults when no args are passed', () => {
    expect(parseArgs([])).toEqual({ dryRun: false });
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  main() — dry-run + happy-path                                              */
/* ────────────────────────────────────────────────────────────────────────── */

describe('main', () => {
  it('prints "nothing to retag" and exits 0 when no targets qualify', async () => {
    fixtureState.repos = []; // empty library
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
    const code = await main({ dryRun: false });
    spy.mockRestore();
    expect(code).toBe(0);
    expect(logs.join('\n')).toMatch(/Nothing to retag/);
  });

  it('dry-run reports the count and exits without calling runBatch', async () => {
    fixtureState.repos = [makeRepo({ slug: 'a/b' }), makeRepo({ slug: 'c/d' })];
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
    const fakeRunBatch = vi.fn();
    const code = await main({ dryRun: true }, { runBatch: fakeRunBatch });
    spy.mockRestore();
    expect(code).toBe(0);
    expect(fakeRunBatch).not.toHaveBeenCalled();
    expect(logs.join('\n')).toMatch(/Would submit 2 repos/);
    expect(logs.join('\n')).toContain('  - a/b');
    expect(logs.join('\n')).toContain('  - c/d');
  });

  it('respects --limit before submitting', async () => {
    fixtureState.repos = [
      makeRepo({ slug: 'a/b' }),
      makeRepo({ slug: 'c/d' }),
      makeRepo({ slug: 'e/f' }),
    ];
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
    const fakeRunBatch = vi.fn().mockResolvedValue({
      batchId: 'b1',
      succeeded: [],
      dropped: [],
      counts: { succeeded: 0, errored: 0, canceled: 0, expired: 0, processing: 0 },
    } satisfies BatchRunSummary);
    await main({ dryRun: false, limit: 2 }, { runBatch: fakeRunBatch });
    expect(fakeRunBatch).toHaveBeenCalledTimes(1);
    const submittedTargets = fakeRunBatch.mock.calls[0][0] as Array<{ slug: string }>;
    expect(submittedTargets.map((t) => t.slug)).toEqual(['a/b', 'c/d']);
  });

  it('writes frontmatter for every succeeded entry', async () => {
    fixtureState.repos = [makeRepo({ slug: 'a/b' })];
    // Seed a repo MD for a/b so writeBackResults has a file to patch.
    const { upsertRepo } = await import('../../lib/repo-store');
    await upsertRepo(
      {
        url: 'https://github.com/a/b',
        tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      },
      '',
    );

    const fakeRunBatch = vi.fn().mockResolvedValue({
      batchId: 'b_xyz',
      succeeded: [
        {
          slug: 'a/b',
          usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
          result: {
            tags: [
              { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' },
            ],
            needsReview: false,
            dropped: [],
          },
        },
      ],
      dropped: [],
      counts: { succeeded: 1, errored: 0, canceled: 0, expired: 0, processing: 0 },
    } satisfies BatchRunSummary);

    vi.spyOn(console, 'log').mockImplementation(() => {});
    const code = await main({ dryRun: false }, { runBatch: fakeRunBatch });
    expect(code).toBe(0);

    const onDisk = await fs.readFile(path.join(root, 'repos', 'a__b', 'notes.md'), 'utf8');
    expect(onDisk).toContain('llmSuggestedTags');
    expect(onDisk).toContain('slug: lib');
    expect(onDisk).toContain('llmNeedsReview: true');
  });
});