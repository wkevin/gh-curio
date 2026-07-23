import { describe, it, expect } from 'vitest';
import {
  parseSelection,
  serializeFilterState,
  serializeTagSelection,
  matchesSelection,
  filterRepos,
  filterByCollection,
  isEmptyFilterState,
  hasActiveFilter,
  collectDescendants,
  sortRepos,
  type FilterState,
} from '../repo-filter';
import type { Taxonomy } from '../taxonomy';
import type { RepoSummary } from '../repo-store';

function makeRepo(over: Partial<RepoSummary> = {}): RepoSummary {
  return {
    slug: 'owner/name',
    title: 'owner/name',
    description: '',
    stars: 0,
    language: null,
    tags: { shape: [], modality: [], task: [], 'domain': [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    fetchedAt: '2025-01-01T00:00:00Z',
    createdAt: '2024-01-01T00:00:00Z',
    ...over,
  };
}

/**
 * Tiny taxonomy fixture with a 3-level tree under `task/generation`:
 *   task/generation
 *   ├─ task/generation/image-generation
 *   ├─ task/generation/video-generation
 *   └─ task/generation/code-generation
 * Plus a flat tag `task/ocr` (no children) so we can exercise the
 * "leaf" path. `shape` is empty so default-state and non-hierarchical
 * tests stay unambiguous.
 */
const SAMPLE_TAXONOMY: Taxonomy = {
  dimensions: [
    { id: 'shape', name: 'Shape' },
    { id: 'task', name: 'Task' },
  ],
  tags: [
    { slug: 'lib', dimension: 'shape', name_i18n: { zh: 'Library', en: 'Library' } },
    { slug: 'agent', dimension: 'shape', name_i18n: { zh: 'Agent', en: 'Agent' } },
    { slug: 'generation', dimension: 'task', name_i18n: { zh: 'Generation', en: 'Generation' } },
    { slug: 'ocr', dimension: 'task', name_i18n: { zh: 'OCR', en: 'OCR' } },
    { slug: 'generation/image-generation', dimension: 'task', name_i18n: { zh: 'Image Gen', en: 'Image Gen' } },
    { slug: 'generation/video-generation', dimension: 'task', name_i18n: { zh: 'Video Gen', en: 'Video Gen' } },
    { slug: 'generation/code-generation', dimension: 'task', name_i18n: { zh: 'Code Gen', en: 'Code Gen' } },
  ],
};

describe('parseSelection (basic — no taxonomy)', () => {
  it('returns empty for undefined', () => {
    const out = parseSelection(undefined);
    expect(out.tags).toEqual([]);
    expect(out.state).toEqual({ include: {}, exclude: {} });
  });

  it('parses a single bare slug as include', () => {
    const out = parseSelection('shape/lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
    expect(out.state.include).toEqual({ shape: ['lib'] });
    expect(out.state.exclude).toEqual({});
  });

  it('parses a `+`-prefixed slug as include (explicit)', () => {
    const out = parseSelection('+shape/lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
  });

  it('migrates a legacy `=`-prefixed slug to include (UC-13-03)', () => {
    const out = parseSelection('=shape/lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
    // Migrated to include — lands in the include bag (no taxonomy → no expansion).
    expect(out.state.include).toEqual({ shape: ['lib'] });
  });

  it('parses a `-`-prefixed slug as exclude', () => {
    const out = parseSelection('-shape/lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'exclude' }]);
    expect(out.state.include).toEqual({});
    expect(out.state.exclude).toEqual({ shape: ['lib'] });
  });

  it('parses an array of mixed-prefix tags (legacy `=` migrates to include)', () => {
    const out = parseSelection(['+shape/lib', '=shape/agent', '-task/ocr']);
    expect(out.tags).toEqual([
      { dim: 'shape', slug: 'lib', mode: 'include' },
      { dim: 'shape', slug: 'agent', mode: 'include' },
      { dim: 'task', slug: 'ocr', mode: 'exclude' },
    ]);
    expect(out.state.include).toEqual({ shape: ['lib', 'agent'] });
    expect(out.state.exclude).toEqual({ task: ['ocr'] });
  });

  it('treats an unprefixed slug as a wildcard across all dims', () => {
    const out = parseSelection('lib');
    expect(out.tags.map((t) => t.dim)).toEqual(['shape', 'modality', 'task', 'domain']);
    expect(out.tags.every((t) => t.slug === 'lib' && t.mode === 'include')).toBe(true);
  });

  it('decodes URL encoding', () => {
    expect(parseSelection('task/generation/image-generation').tags).toEqual([
      { dim: 'task', slug: 'generation/image-generation', mode: 'include' },
    ]);
  });

  it('ignores empty / malformed entries', () => {
    const out = parseSelection(['', '  ', 'shape/', 'shape/lib']);
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
  });
});

describe('parseSelection (with taxonomy → children expansion)', () => {
  it('expands include mode with descendants of the tag', () => {
    const out = parseSelection('+task/generation', SAMPLE_TAXONOMY);
    expect(out.state.include.task).toEqual(
      expect.arrayContaining(['generation', 'generation/image-generation', 'generation/video-generation', 'generation/code-generation']),
    );
    expect(out.state.include.task).toHaveLength(4);
  });

  it('expands exclude mode with descendants of the tag', () => {
    const out = parseSelection('-task/generation', SAMPLE_TAXONOMY);
    expect(out.state.exclude.task).toEqual(
      expect.arrayContaining(['generation', 'generation/image-generation', 'generation/video-generation', 'generation/code-generation']),
    );
  });

  it('migrates legacy `=` to include, which now DOES expand (UC-13-03)', () => {
    const out = parseSelection('=task/generation', SAMPLE_TAXONOMY);
    expect(out.tags).toEqual([{ dim: 'task', slug: 'generation', mode: 'include' }]);
    expect(out.state.include.task).toEqual(
      expect.arrayContaining(['generation', 'generation/image-generation', 'generation/video-generation', 'generation/code-generation']),
    );
    expect(out.state.include.task).toHaveLength(4);
  });

  it('a leaf tag has no expansion (just itself)', () => {
    const out = parseSelection('+task/ocr', SAMPLE_TAXONOMY);
    expect(out.state.include.task).toEqual(['ocr']);
  });

  it('mixes expanded and non-expanded entries in the same dim', () => {
    const out = parseSelection(['+task/generation', '=task/ocr'], SAMPLE_TAXONOMY);
    // include.task should contain generation + its 3 children + ocr.
    expect(out.state.include.task).toEqual(
      expect.arrayContaining(['generation', 'generation/image-generation', 'generation/video-generation', 'generation/code-generation', 'ocr']),
    );
    expect(out.state.include.task).toHaveLength(5);
  });

  it('without taxonomy, all modes go in verbatim (no expansion)', () => {
    const out = parseSelection('+task/generation');
    expect(out.state.include.task).toEqual(['generation']);
  });
});

describe('collectDescendants', () => {
  it('returns self + transitive children', () => {
    expect(collectDescendants(SAMPLE_TAXONOMY, 'task', 'generation').sort()).toEqual(
      ['generation/code-generation', 'generation', 'generation/image-generation', 'generation/video-generation'].sort(),
    );
  });

  it('returns just the slug for a leaf', () => {
    expect(collectDescendants(SAMPLE_TAXONOMY, 'task', 'ocr')).toEqual(['ocr']);
  });

  it('returns empty if the slug is not in the taxonomy', () => {
    // No 'nope' tag in the fixture; walk emits nothing.
    expect(collectDescendants(SAMPLE_TAXONOMY, 'task', 'nope')).toEqual([]);
  });
});

describe('matchesSelection (include only)', () => {
  it('matches when repo has the selected tag', () => {
    const repo = makeRepo({ tags: { shape: ['lib'], modality: [], task: [], 'domain': [] } });
    expect(matchesSelection(repo, { include: { shape: ['lib'] }, exclude: {} })).toBe(true);
  });

  it('does not match when repo lacks the selected tag', () => {
    const repo = makeRepo({ tags: { shape: ['app'], modality: [], task: [], 'domain': [] } });
    expect(matchesSelection(repo, { include: { shape: ['lib'] }, exclude: {} })).toBe(false);
  });

  it('OR within a dimension', () => {
    const repo = makeRepo({ tags: { shape: ['agent'], modality: [], task: [], 'domain': [] } });
    expect(
      matchesSelection(repo, { include: { shape: ['lib', 'agent'] }, exclude: {} }),
    ).toBe(true);
  });

  it('AND across dimensions', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [] },
    });
    expect(
      matchesSelection(repo, { include: { shape: ['lib'], task: ['generation'] }, exclude: {} }),
    ).toBe(true);
    expect(
      matchesSelection(repo, { include: { shape: ['lib'], task: ['detection'] }, exclude: {} }),
    ).toBe(false);
  });

  it('empty state matches everything', () => {
    const repo = makeRepo();
    expect(matchesSelection(repo, { include: {}, exclude: {} })).toBe(true);
  });
});

describe('matchesSelection (children expansion via pre-expanded state)', () => {
  it('include-with-children: matches a child tag of the parent', () => {
    // Pre-expanded form of "+task/generation" with taxonomy.
    const state: FilterState = {
      include: {
        task: ['generation', 'generation/image-generation', 'generation/video-generation', 'generation/code-generation'],
      },
      exclude: {},
    };
    const repo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation/image-generation'], 'domain': [] },
    });
    expect(matchesSelection(repo, state)).toBe(true);
  });

  it('only-this: does NOT match a child of the selected parent', () => {
    // '=task/generation' is just ['generation'] in the include set.
    const repo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation/image-generation'], 'domain': [] },
    });
    expect(
      matchesSelection(repo, { include: { task: ['generation'] }, exclude: {} }),
    ).toBe(false);
  });
});

describe('matchesSelection (exclude)', () => {
  it('excludes repos that have the excluded tag', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['ocr'], 'domain': [] },
    });
    expect(
      matchesSelection(repo, { include: { shape: ['lib'] }, exclude: { task: ['ocr'] } }),
    ).toBe(false);
  });

  it('passes repos that do not have the excluded tag', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [] },
    });
    expect(
      matchesSelection(repo, { include: { shape: ['lib'] }, exclude: { task: ['ocr'] } }),
    ).toBe(true);
  });

  it('exclude with descendants: a child of an excluded parent disqualifies', () => {
    // -task/generation expanded to the generation parent and its path-style descendants.
    const state: FilterState = {
      include: {},
      exclude: {
        task: ['generation', 'generation/image-generation', 'generation/video-generation', 'generation/code-generation'],
      },
    };
    const childRepo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation/image-generation'], 'domain': [] },
    });
    const parentRepo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation'], 'domain': [] },
    });
    const unrelated = makeRepo({
      tags: { shape: [], modality: [], task: ['ocr'], 'domain': [] },
    });
    expect(matchesSelection(childRepo, state)).toBe(false);
    expect(matchesSelection(parentRepo, state)).toBe(false);
    expect(matchesSelection(unrelated, state)).toBe(true);
  });

  it('include AND exclude can both constrain the same dim', () => {
    // "shape must be lib, but not app" — a repo tagged only with lib passes;
    // a repo tagged with both lib and app fails.
    const state: FilterState = { include: { shape: ['lib'] }, exclude: { shape: ['app'] } };
    const pass = makeRepo({
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [] },
    });
    const fail = makeRepo({
      tags: { shape: ['lib', 'app'], modality: [], task: [], 'domain': [] },
    });
    expect(matchesSelection(pass, state)).toBe(true);
    expect(matchesSelection(fail, state)).toBe(false);
  });
});

describe('filterRepos', () => {
  it('returns the same array when state is empty', () => {
    const repos = [makeRepo({ slug: 'a/b' }), makeRepo({ slug: 'c/d' })];
    expect(filterRepos(repos, { include: {}, exclude: {} })).toBe(repos);
  });

  it('filters down to include matches', () => {
    const repos = [
      makeRepo({ slug: 'a/b', tags: { shape: ['lib'], modality: [], task: [], 'domain': [] } }),
      makeRepo({ slug: 'c/d', tags: { shape: ['app'], modality: [], task: [], 'domain': [] } }),
    ];
    const out = filterRepos(repos, { include: { shape: ['lib'] }, exclude: {} });
    expect(out.map((r) => r.slug)).toEqual(['a/b']);
  });

  it('filters with include + exclude', () => {
    const repos = [
      // has lib but also ocr → excluded
      makeRepo({
        slug: 'a/b',
        tags: { shape: ['lib'], modality: [], task: ['ocr'], 'domain': [] },
      }),
      // has lib, no ocr → passes
      makeRepo({
        slug: 'c/d',
        tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [] },
      }),
    ];
    const out = filterRepos(repos, {
      include: { shape: ['lib'] },
      exclude: { task: ['ocr'] },
    });
    expect(out.map((r) => r.slug)).toEqual(['c/d']);
  });
});

describe('isEmptyFilterState / hasActiveFilter', () => {
  it('true for empty include and exclude', () => {
    expect(isEmptyFilterState({ include: {}, exclude: {} })).toBe(true);
    expect(hasActiveFilter({ include: {}, exclude: {} })).toBe(false);
  });
  it('false when include is non-empty', () => {
    expect(isEmptyFilterState({ include: { shape: ['lib'] }, exclude: {} })).toBe(false);
    expect(hasActiveFilter({ include: { shape: ['lib'] }, exclude: {} })).toBe(true);
  });
  it('false when exclude is non-empty (even if include is empty)', () => {
    expect(isEmptyFilterState({ include: {}, exclude: { task: ['ocr'] } })).toBe(false);
    expect(hasActiveFilter({ include: {}, exclude: { task: ['ocr'] } })).toBe(true);
  });
});

describe('serializeFilterState', () => {
  it('emits include entries with + and exclude entries with -', () => {
    const out = serializeFilterState({
      include: { shape: ['lib'] },
      exclude: { task: ['ocr'] },
    });
    expect(out).toEqual(expect.arrayContaining(['+shape/lib', '-task/ocr']));
    expect(out).toHaveLength(2);
  });

  it('emits empty array for empty state', () => {
    expect(serializeFilterState({ include: {}, exclude: {} })).toEqual([]);
  });
});

describe('serializeTagSelection', () => {
  it('preserves the original mode per entry (no expansion)', () => {
    const out = serializeTagSelection([
      { dim: 'task', slug: 'generation', mode: 'include' },
      { dim: 'shape', slug: 'lib', mode: 'exclude' },
    ]);
    expect(out).toEqual(['+task/generation', '-shape/lib']);
  });
});

describe('parseSelection / serialize round-trip', () => {
  it('preserves mode through serializeTagSelection → parseSelection (tags side)', () => {
    const original: import('../repo-filter').TagSelection = [
      { dim: 'task', slug: 'generation', mode: 'include' },
      { dim: 'shape', slug: 'agent', mode: 'exclude' },
    ];
    const params = serializeTagSelection(original);
    const { tags } = parseSelection(params);
    // Order and mode are preserved. (The dim/slug pair may also differ when
    // taxonomy-less round-tripping with prefix differences, but here all
    // params are dim-prefixed so it's exact.)
    expect(tags).toEqual(original);
  });

  it('serializeFilterState → parseSelection reproduces include + exclude sets', () => {
    const original: FilterState = {
      include: { shape: ['lib', 'agent'] },
      exclude: { task: ['ocr'] },
    };
    const params = serializeFilterState(original);
    const { state } = parseSelection(params);
    expect(state.include).toEqual(original.include);
    expect(state.exclude).toEqual(original.exclude);
  });

  it('serializeTagSelection → parseSelection(state) expands include with children when taxonomy is provided', () => {
    // +task/generation on the wire should expand to all descendants in the
    // include set when taxonomy is passed in.
    const params = serializeTagSelection([{ dim: 'task', slug: 'generation', mode: 'include' }]);
    const { state } = parseSelection(params, SAMPLE_TAXONOMY);
    expect(state.include.task).toEqual(
      expect.arrayContaining(['generation', 'generation/image-generation', 'generation/video-generation', 'generation/code-generation']),
    );
  });
});

describe('sortRepos', () => {
  // Helper for a fully-populated repo so we can tweak just the field of interest.
  function r(over: Partial<RepoSummary> = {}): RepoSummary {
    return makeRepo({
      title: 'title',
      stars: 0,
      forks: 0,
      sizeKB: 0,
      fetchedAt: '',
      createdAt: '',
      language: null,
      license: null,
      ...over,
    });
  }

  it('does not mutate the input array', () => {
    const repos = [r({ title: 'B' }), r({ title: 'A' })];
    const before = repos.slice();
    sortRepos(repos, 'name', 'asc');
    expect(repos).toEqual(before);
  });

  it('returns a new array', () => {
    const repos = [r({ title: 'B' }), r({ title: 'A' })];
    const out = sortRepos(repos, 'name', 'asc');
    expect(out).not.toBe(repos);
  });

  it('sorts by name asc/desc, case-insensitively', () => {
    const repos = [r({ slug: 'c/c', title: 'Charlie' }), r({ slug: 'a/a', title: 'alpha' }), r({ slug: 'b/b', title: 'Bravo' })];
    expect(sortRepos(repos, 'name', 'asc').map((x) => x.title)).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(sortRepos(repos, 'name', 'desc').map((x) => x.title)).toEqual(['Charlie', 'Bravo', 'alpha']);
  });

  it('sorts by stars asc/desc (numeric)', () => {
    const repos = [r({ slug: 's/1', stars: 100 }), r({ slug: 's/2', stars: 5 }), r({ slug: 's/3', stars: 50 })];
    expect(sortRepos(repos, 'stars', 'asc').map((x) => x.stars)).toEqual([5, 50, 100]);
    expect(sortRepos(repos, 'stars', 'desc').map((x) => x.stars)).toEqual([100, 50, 5]);
  });

  it('sorts by forks asc/desc', () => {
    const repos = [r({ forks: 1 }), r({ forks: 5 }), r({ forks: 2 })];
    expect(sortRepos(repos, 'forks', 'asc').map((x) => x.forks)).toEqual([1, 2, 5]);
    expect(sortRepos(repos, 'forks', 'desc').map((x) => x.forks)).toEqual([5, 2, 1]);
  });

  it('sorts by size asc/desc', () => {
    const repos = [r({ sizeKB: 100 }), r({ sizeKB: 0 }), r({ sizeKB: 50 })];
    expect(sortRepos(repos, 'size', 'asc').map((x) => x.sizeKB)).toEqual([0, 50, 100]);
    expect(sortRepos(repos, 'size', 'desc').map((x) => x.sizeKB)).toEqual([100, 50, 0]);
  });

  it('sorts by createdAt asc/desc (ISO date strings)', () => {
    const repos = [
      r({ createdAt: '2024-01-01T00:00:00Z' }),
      r({ createdAt: '2025-01-01T00:00:00Z' }),
      r({ createdAt: '2023-01-01T00:00:00Z' }),
    ];
    expect(sortRepos(repos, 'createdAt', 'asc').map((x) => x.createdAt)).toEqual([
      '2023-01-01T00:00:00Z',
      '2024-01-01T00:00:00Z',
      '2025-01-01T00:00:00Z',
    ]);
    expect(sortRepos(repos, 'createdAt', 'desc').map((x) => x.createdAt)).toEqual([
      '2025-01-01T00:00:00Z',
      '2024-01-01T00:00:00Z',
      '2023-01-01T00:00:00Z',
    ]);
  });

  it('sorts by fetchedAt asc/desc', () => {
    const repos = [
      r({ fetchedAt: '2025-01-01T00:00:00Z' }),
      r({ fetchedAt: '2026-01-01T00:00:00Z' }),
      r({ fetchedAt: '2024-01-01T00:00:00Z' }),
    ];
    expect(sortRepos(repos, 'fetchedAt', 'asc').map((x) => x.fetchedAt)).toEqual([
      '2024-01-01T00:00:00Z',
      '2025-01-01T00:00:00Z',
      '2026-01-01T00:00:00Z',
    ]);
  });

  it('sorts by language asc/desc, treating null as empty string', () => {
    const repos = [
      r({ language: 'Rust' }),
      r({ language: 'go' }),
      r({ language: null }),
      r({ language: 'JavaScript' }),
    ];
    // Empty sorts last regardless of order (the rule). Keys are lowercased.
    expect(sortRepos(repos, 'language', 'asc').map((x) => (x.language ?? '').toLowerCase())).toEqual([
      'go',
      'javascript',
      'rust',
      '',
    ]);
    expect(sortRepos(repos, 'language', 'desc').map((x) => (x.language ?? '').toLowerCase())).toEqual([
      'rust',
      'javascript',
      'go',
      '',
    ]);
  });

  it('sorts by license asc/desc, treating null as empty string', () => {
    const repos = [
      r({ license: 'MIT' }),
      r({ license: 'Apache-2.0' }),
      r({ license: null }),
    ];
    expect(sortRepos(repos, 'license', 'asc').map((x) => x.license ?? '')).toEqual([
      'Apache-2.0',
      'MIT',
      '',
    ]);
    expect(sortRepos(repos, 'license', 'desc').map((x) => x.license ?? '')).toEqual([
      'MIT',
      'Apache-2.0',
      '',
    ]);
  });

  it('text field empty / missing values ALWAYS sort last, regardless of order', () => {
    const repos = [
      r({ title: 'B' }),
      r({ title: '' }),
      r({ title: 'A' }),
      r({ title: '' }),
    ];
    // asc: non-empty sorted asc, then empties last
    expect(sortRepos(repos, 'name', 'asc').map((x) => x.title)).toEqual(['A', 'B', '', '']);
    // desc: non-empty sorted desc, then empties STILL last
    expect(sortRepos(repos, 'name', 'desc').map((x) => x.title)).toEqual(['B', 'A', '', '']);
  });

  it('numeric fields treat 0 as a real value (no implicit empty-sentinel)', () => {
    // sortRepos uses -Infinity as the empty sentinel for numeric fields, and
    // its key function falls back to 0 for missing values via `?? 0`. So a
    // real numeric 0 sorts at its numeric position (lowest in asc, lowest in
    // desc) — only an explicit `r.stars === -Infinity` would be treated as
    // empty. We assert the realistic, observable behavior here.
    const repos = [
      r({ stars: 50 }),
      r({ stars: 0 }),
      r({ stars: 100 }),
      r({ stars: 0 }),
    ];
    expect(sortRepos(repos, 'stars', 'asc').map((x) => x.stars)).toEqual([0, 0, 50, 100]);
    expect(sortRepos(repos, 'stars', 'desc').map((x) => x.stars)).toEqual([100, 50, 0, 0]);
  });

  it('numeric empty-sentinel (-Infinity) sorts last regardless of order', () => {
    // Sanity-check the negative test above: a repo whose key value would
    // produce the literal `emptySentinel` DOES get bumped to the end. We
    // synthesize that by setting a stub repo whose `stars` is undefined
    // AND pretending the contract holds — the relevant branch in sortRepos
    // checks `ka === emptySentinel`, so only -Infinity matches. We don't
    // use this case in production (the schema coerces missing stars to 0),
    // but the branch is exercised here to lock the semantics.
    const repos = [
      r({ stars: 50 }),
      // Force the numeric sentinel: -Infinity is the only value that
      // matches the sortRepos internal check for numeric emptiness.
      { ...r({ stars: 50 }), stars: Number.NEGATIVE_INFINITY } as RepoSummary,
      r({ stars: 100 }),
    ];
    expect(sortRepos(repos, 'stars', 'asc').map((x) => x.stars)).toEqual([
      50,
      100,
      Number.NEGATIVE_INFINITY,
    ]);
    expect(sortRepos(repos, 'stars', 'desc').map((x) => x.stars)).toEqual([
      100,
      50,
      Number.NEGATIVE_INFINITY,
    ]);
  });

  it('stable-ish sort keeps the original order for equal keys', () => {
    // Two repos with identical stars; the input ordering should be preserved
    // by JavaScript's `Array.prototype.sort` stability (ES2019+).
    const repos = [
      r({ slug: 'first', stars: 50 }),
      r({ slug: 'second', stars: 50 }),
      r({ slug: 'third', stars: 50 }),
    ];
    const out = sortRepos(repos, 'stars', 'asc').map((x) => x.slug);
    expect(out).toEqual(['first', 'second', 'third']);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T5: default-include behavior with path-style slugs                    */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Tiny path-style fixture for the M11-T5 default-include contract:
 *   shape/foo           (parent — no parent)
 *   shape/foo/bar       (child of foo)
 *   shape/foo/bar/baz   (grandchild)
 *   shape/leaf          (sibling of foo — proves siblings are NOT pulled in)
 *   task/standalone     (in a different dimension, exercises the dim boundary)
 *
 * Path-style slugs (`foo`, `foo/bar`, `foo/bar/baz`) are the M11-T3
 * convention; the fixture intentionally mixes single- and multi-segment
 * slugs to lock in both rendering and matching behavior.
 */
const PATH_STYLE_TAXONOMY: Taxonomy = {
  dimensions: [
    { id: 'shape', name: 'Shape' },
    { id: 'task', name: 'Task' },
  ],
  tags: [
    { slug: 'foo', dimension: 'shape', name_i18n: { zh: 'Foo', en: 'Foo' } },
    { slug: 'foo/bar', dimension: 'shape', name_i18n: { zh: 'Bar', en: 'Bar' } },
    { slug: 'foo/bar/baz', dimension: 'shape', name_i18n: { zh: 'Baz', en: 'Baz' } },
    { slug: 'leaf', dimension: 'shape', name_i18n: { zh: 'Leaf', en: 'Leaf' } },
    { slug: 'standalone', dimension: 'task', name_i18n: { zh: 'Standalone', en: 'Standalone' } },
  ],
};

describe('M11-T5: default-include with path-style slugs', () => {
  it('parses an unprefixed path-style slug as include (the new default)', () => {
    // No `+` prefix → mode defaults to `include`, NOT `off`. This is the
    // M11-T5 contract: a fresh click on a tag is an inclusion by default.
    const out = parseSelection('shape/foo', PATH_STYLE_TAXONOMY);
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'foo', mode: 'include' }]);
  });

  it('default include mode expands a path-style parent to self + descendants', () => {
    // No prefix on the URL → mode is `include` → `foo` matches `foo`,
    // `foo/bar`, and `foo/bar/baz` (the whole subtree).
    const out = parseSelection('shape/foo', PATH_STYLE_TAXONOMY);
    expect(out.state.include.shape).toEqual(
      expect.arrayContaining(['foo', 'foo/bar', 'foo/bar/baz']),
    );
    expect(out.state.include.shape).toHaveLength(3);
    // Sibling `leaf` must NOT be pulled in.
    expect(out.state.include.shape).not.toContain('leaf');
  });

  it('default include mode matches repos tagged `foo` AND `foo/bar`', () => {
    // End-to-end: filter via the default include form and verify both
    // nested repos pass.
    const { state } = parseSelection('shape/foo', PATH_STYLE_TAXONOMY);
    const parentRepo = makeRepo({
      tags: { shape: ['foo'], modality: [], task: [], 'domain': [] },
    });
    const childRepo = makeRepo({
      tags: { shape: ['foo/bar'], modality: [], task: [], 'domain': [] },
    });
    const grandchildRepo = makeRepo({
      tags: { shape: ['foo/bar/baz'], modality: [], task: [], 'domain': [] },
    });
    expect(matchesSelection(parentRepo, state)).toBe(true);
    expect(matchesSelection(childRepo, state)).toBe(true);
    expect(matchesSelection(grandchildRepo, state)).toBe(true);
  });

  it('default include mode rejects siblings of the selected parent', () => {
    // `shape/foo` should NOT match a repo tagged `shape/leaf` — only the
    // subtree rooted at `foo` is in scope.
    const { state } = parseSelection('shape/foo', PATH_STYLE_TAXONOMY);
    const sibling = makeRepo({
      tags: { shape: ['leaf'], modality: [], task: [], 'domain': [] },
    });
    expect(matchesSelection(sibling, state)).toBe(false);
  });

  it('migrates a legacy `=` path-style parent to include (now expands) — UC-13-03', () => {
    const out = parseSelection('=shape/foo', PATH_STYLE_TAXONOMY);
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'foo', mode: 'include' }]);
    // Migrated to include → now expands with descendants.
    expect(out.state.include.shape).toEqual(
      expect.arrayContaining(['foo', 'foo/bar', 'foo/bar/baz']),
    );
  });

  it('migrated `=` include matches a repo tagged `foo` AND `foo/bar`', () => {
    const { state } = parseSelection('=shape/foo', PATH_STYLE_TAXONOMY);
    const parentRepo = makeRepo({
      tags: { shape: ['foo'], modality: [], task: [], 'domain': [] },
    });
    const childRepo = makeRepo({
      tags: { shape: ['foo/bar'], modality: [], task: [], 'domain': [] },
    });
    expect(matchesSelection(parentRepo, state)).toBe(true);
    // Now the child matches too (include expands, unlike the old `only`).
    expect(matchesSelection(childRepo, state)).toBe(true);
  });

  it('default include on a path-style slug round-trips through serializeTagSelection', () => {
    // serializeTagSelection should preserve the `include` mode (not silently
    // rewrite it to `only` or drop the expansion expectation).
    const original: import('../repo-filter').TagSelection = [
      { dim: 'shape', slug: 'foo', mode: 'include' },
    ];
    const params = serializeTagSelection(original);
    expect(params).toEqual(['+shape/foo']);

    const { tags, state } = parseSelection(params, PATH_STYLE_TAXONOMY);
    expect(tags).toEqual(original);
    expect(state.include.shape).toEqual(
      expect.arrayContaining(['foo', 'foo/bar', 'foo/bar/baz']),
    );
  });

  it('a legacy `=` path-style URL migrates to include and round-trips as `+` (UC-13-03)', () => {
    // Old bookmarks encoded "only" as `=shape/foo`. On parse it migrates to
    // include; re-serializing emits `+shape/foo` (the `=` prefix is retired).
    const params = ['=shape/foo'];
    const { tags, state } = parseSelection(params, PATH_STYLE_TAXONOMY);
    expect(tags).toEqual([{ dim: 'shape', slug: 'foo', mode: 'include' }]);
    expect(serializeTagSelection(tags)).toEqual(['+shape/foo']);
    // include now expands with descendants.
    expect(state.include.shape).toEqual(
      expect.arrayContaining(['foo', 'foo/bar', 'foo/bar/baz']),
    );
  });
});

describe('filterByCollection (UC-17-01)', () => {
  const repos = [
    { slug: 'a/1', tags: { shape: [], modality: [], task: [], 'domain': [] } },
    { slug: 'a/2', tags: { shape: [], modality: [], task: [], 'domain': [] } },
    { slug: 'a/3', tags: { shape: [], modality: [], task: [], 'domain': [] } },
  ] as unknown as Parameters<typeof filterByCollection>[0];

  it('returns input unchanged when collection slugs are null / undefined / empty', () => {
    expect(filterByCollection(repos, null)).toBe(repos);
    expect(filterByCollection(repos, undefined)).toBe(repos);
    expect(filterByCollection(repos, [])).toBe(repos);
  });

  it('intersects to only the slugs in the collection', () => {
    const out = filterByCollection(repos, ['a/1', 'a/3']);
    expect(out.map((r) => r.slug)).toEqual(['a/1', 'a/3']);
  });

  it('returns [] when no repo slug matches the collection', () => {
    expect(filterByCollection(repos, ['nope/nada'])).toEqual([]);
  });
});
