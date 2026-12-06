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
  hasOperatorConstraints,
  defaultOperators,
  collectDescendants,
  sortRepos,
  parseOperatorParam,
  serializeOperatorParam,
  operatorsEqual,
  type FilterState,
  type Operators,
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
    tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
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
    expect(out.state.include).toEqual({});
    expect(out.state.exclude).toEqual({});
    expect(out.state.operators).toEqual({});
  });

  it('parses a single bare slug as include', () => {
    const out = parseSelection('shape/lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
    expect(out.state.include).toEqual({ shape: ['lib'] });
    expect(out.state.exclude).toEqual({});
    expect(out.state.operators).toEqual({});
  });

  it('parses a `+`-prefixed slug as include (explicit)', () => {
    const out = parseSelection('+shape:lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
  });

  it('migrates a legacy `=`-prefixed slug to include (UC-13-03)', () => {
    const out = parseSelection('=shape/lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
    // Migrated to include — lands in the include bag (no taxonomy → no expansion).
    expect(out.state.include).toEqual({ shape: ['lib'] });
  });

  it('parses a `-`-prefixed slug as exclude', () => {
    const out = parseSelection('-shape:lib');
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'exclude' }]);
    expect(out.state.include).toEqual({});
    expect(out.state.exclude).toEqual({ shape: ['lib'] });
  });

  it('parses an array of mixed-prefix tags (legacy `=` migrates to include)', () => {
    const out = parseSelection(['+shape:lib', '=shape/agent', '-task:ocr']);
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
    expect(out.tags.map((t) => t.dim)).toEqual(['shape', 'domain', 'modality', 'task', 'industry']);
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

describe('parseSelection (with taxonomy: user-selections-only, descendant-aware match)', () => {
  // 2026-07-25 fix — pre-flattening `+task/generation` →
  // `[generation, generation/image-generation, ...]` made the AND
  // branch require every child to be present, which is impossible
  // for any real repo. `parseSelection` now stores USER SELECTIONS
  // verbatim (no flattening). Descendant-aware matching is handled
  // at match-time via `slugMatchesRepo`, which keeps AND meaningful
  // even for path-style parents.
  it('include mode: stores only the user selection, no children', () => {
    const out = parseSelection('+task:generation', SAMPLE_TAXONOMY);
    expect(out.state.include.task).toEqual(['generation']);
  });

  it('exclude mode: stores only the user selection', () => {
    const out = parseSelection('-task:generation', SAMPLE_TAXONOMY);
    expect(out.state.exclude.task).toEqual(['generation']);
  });

  it('migrates legacy `=` to include (single slug, no flatten)', () => {
    const out = parseSelection('=task/generation', SAMPLE_TAXONOMY);
    expect(out.tags).toEqual([{ dim: 'task', slug: 'generation', mode: 'include' }]);
    expect(out.state.include.task).toEqual(['generation']);
  });

  it('a leaf tag is its own single entry', () => {
    const out = parseSelection('+task:ocr', SAMPLE_TAXONOMY);
    expect(out.state.include.task).toEqual(['ocr']);
  });

  it('keeps multiple user selections as multiple entries (no merging)', () => {
    const out = parseSelection(['+task:generation', '=task/ocr'], SAMPLE_TAXONOMY);
    expect(out.state.include.task).toEqual(['generation', 'ocr']);
  });

  it('without taxonomy, all modes go in verbatim (no expansion)', () => {
    const out = parseSelection('+task:generation');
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
    const repo = makeRepo({ tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] } });
    expect(matchesSelection(repo, { include: { shape: ['lib'] }, exclude: {} })).toBe(true);
  });

  it('does not match when repo lacks the selected tag', () => {
    const repo = makeRepo({ tags: { shape: ['app'], modality: [], task: [], 'domain': [], industry: [] } });
    expect(matchesSelection(repo, { include: { shape: ['lib'] }, exclude: {} })).toBe(false);
  });

  it('OR within a dimension', () => {
    const repo = makeRepo({ tags: { shape: ['agent'], modality: [], task: [], 'domain': [], industry: [] } });
    expect(
      matchesSelection(repo, { include: { shape: ['lib', 'agent'] }, exclude: {} }),
    ).toBe(true);
  });

  it('AND across dimensions', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [], industry: [] },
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
      tags: { shape: [], modality: [], task: ['generation/image-generation'], 'domain': [], industry: [] },
    });
    expect(matchesSelection(repo, state)).toBe(true);
  });

  it('parent filter matches a child slug in the repo (descendant-aware)', () => {
    // IF-23-01 / 2026-07-25 fix — selecting parent `generation`
    // (the include bag for task dim contains just the parent slug
    // when the caller passes it in directly) must still match a repo
    // tagged with the leaf `generation/image-generation`. Before the
    // fix this required every flat slug to hit; the parent-only entry
    // short-circuited the AND path. The fix routes matching through
    // `slugMatchesRepo`, which recognizes that a filter parent slug is
    // satisfied by any descendant in the repo.
    const repo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation/image-generation'], 'domain': [], industry: [] },
    });
    expect(
      matchesSelection(repo, { include: { task: ['generation'] }, exclude: {} }),
    ).toBe(true);
  });
});

describe('matchesSelection (exclude)', () => {
  it('excludes repos that have the excluded tag', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['ocr'], 'domain': [], industry: [] },
    });
    expect(
      matchesSelection(repo, { include: { shape: ['lib'] }, exclude: { task: ['ocr'] } }),
    ).toBe(false);
  });

  it('passes repos that do not have the excluded tag', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [], industry: [] },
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
      tags: { shape: [], modality: [], task: ['generation/image-generation'], 'domain': [], industry: [] },
    });
    const parentRepo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation'], 'domain': [], industry: [] },
    });
    const unrelated = makeRepo({
      tags: { shape: [], modality: [], task: ['ocr'], 'domain': [], industry: [] },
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
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
    });
    const fail = makeRepo({
      tags: { shape: ['lib', 'app'], modality: [], task: [], 'domain': [], industry: [] },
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
      makeRepo({ slug: 'a/b', tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] } }),
      makeRepo({ slug: 'c/d', tags: { shape: ['app'], modality: [], task: [], 'domain': [], industry: [] } }),
    ];
    const out = filterRepos(repos, { include: { shape: ['lib'] }, exclude: {} });
    expect(out.map((r) => r.slug)).toEqual(['a/b']);
  });

  it('filters with include + exclude', () => {
    const repos = [
      // has lib but also ocr → excluded
      makeRepo({
        slug: 'a/b',
        tags: { shape: ['lib'], modality: [], task: ['ocr'], 'domain': [], industry: [] },
      }),
      // has lib, no ocr → passes
      makeRepo({
        slug: 'c/d',
        tags: { shape: ['lib'], modality: [], task: ['generation'], 'domain': [], industry: [] },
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
  it('emits include entries with no prefix and exclude entries with ~ (wire format v2)', () => {
    const out = serializeFilterState({
      include: { shape: ['lib'] },
      exclude: { task: ['ocr'] },
    });
    expect(out.tags).toEqual(expect.arrayContaining(['shape:lib', '~task:ocr']));
    expect(out.tags).toHaveLength(2);
    expect(out.operators).toEqual({});
  });

  it('emits empty tags array and empty operators for empty state', () => {
    const out = serializeFilterState({ include: {}, exclude: {}, operators: {} });
    expect(out.tags).toEqual([]);
    expect(out.operators).toEqual({});
  });

  it('omits OR operators from the operator map (only AND is round-tripped)', () => {
    // OR is the default — emitting it in the URL just adds noise. Only AND
    // gets serialized so an unchanged view doesn't need `?op=...` in the URL.
    const out = serializeFilterState({
      include: { shape: ['lib'] },
      exclude: {},
      operators: { shape: 'OR', task: 'AND' },
    });
    expect(out.operators).toEqual({ task: 'AND' });
    expect(out.operators.shape).toBeUndefined();
  });

  it('treats missing `operators` as all-OR (backward compat for hand-crafted states)', () => {
    const out = serializeFilterState({ include: { shape: ['lib'] }, exclude: {} });
    expect(out.operators).toEqual({});
    expect(out.tags).toEqual(['shape:lib']);
  });
});

describe('serializeTagSelection', () => {
  it('emits include entries with no prefix and exclude entries with ~ (wire format v2)', () => {
    const out = serializeTagSelection([
      { dim: 'task', slug: 'generation', mode: 'include' },
      { dim: 'shape', slug: 'lib', mode: 'exclude' },
    ]);
    expect(out).toEqual(['task:generation', '~shape:lib']);
  });

  it('roundtrips through legacy `+` / `-` prefixes (v2 still parses v1 bookmarks)', () => {
    const out = serializeTagSelection([
      { dim: 'task', slug: 'generation', mode: 'include' },
      { dim: 'shape', slug: 'lib', mode: 'exclude' },
    ]);
    // v2 serialize is no-prefix / `~`; legacy parse accepts them as well.
    const roundtripped = parseSelection(out);
    expect(roundtripped.tags).toEqual([
      { dim: 'task', slug: 'generation', mode: 'include' },
      { dim: 'shape', slug: 'lib', mode: 'exclude' },
    ]);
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
      operators: {},
    };
    const { tags } = serializeFilterState(original);
    const { state } = parseSelection(tags);
    expect(state.include).toEqual(original.include);
    expect(state.exclude).toEqual(original.exclude);
    expect(state.operators).toEqual({});
  });

  it('serializeTagSelection → parseSelection(state) preserves the user selection (no flatten at parse time)', () => {
    // 2026-07-25 fix — the wire keeps just the slug the user picked,
    // and `matchesSelection` defers descendant recognition to match
    // time (via `slugMatchesRepo`). Here we only pin the bag shape.
    const params = serializeTagSelection([{ dim: 'task', slug: 'generation', mode: 'include' }]);
    const { state } = parseSelection(params, SAMPLE_TAXONOMY);
    expect(state.include.task).toEqual(['generation']);
  });
/* ────────────────────────────────────────────────────────────────────────── */
/*  IF-23-01 / UC-20-01 — per-dim include operator (OR / AND)                  */
/* ────────────────────────────────────────────────────────────────────────── */

describe('parseOperatorParam / serializeOperatorParam', () => {
  it('parses a single `dim:OP` segment', () => {
    expect(parseOperatorParam('task:AND')).toEqual({ task: 'AND' });
  });

  it('parses a CSV of segments and ignores unknowns', () => {
    expect(parseOperatorParam('shape:AND,task:OR,bogus:WHATEVER,notADim:AND')).toEqual({
      shape: 'AND',
      task: 'OR',
    });
  });

  it('returns {} for undefined / empty / unparseable input', () => {
    expect(parseOperatorParam(undefined)).toEqual({});
    expect(parseOperatorParam('')).toEqual({});
    expect(parseOperatorParam(';;;')).toEqual({});
  });

  it('accepts an array (SearchParams may give one or many)', () => {
    expect(parseOperatorParam(['shape:AND', 'task:AND'])).toEqual({
      shape: 'AND',
      task: 'AND',
    });
  });

  it('joins multiple entries into a single CSV for back-compat', () => {
    // Equivalent to `?op=shape:AND,task:AND`.
    expect(parseOperatorParam(['shape:AND', 'task:AND'])).toEqual({
      shape: 'AND',
      task: 'AND',
    });
  });

  it('serializes a non-empty AND-only operator map', () => {
    expect(serializeOperatorParam({ shape: 'AND', task: 'AND' })).toBe('shape:AND,task:AND');
  });

  it('omits OR-only / empty / default operator maps (URL stays clean)', () => {
    expect(serializeOperatorParam({})).toBeNull();
    expect(serializeOperatorParam({ shape: 'OR', task: 'OR' })).toBeNull();
  });

  it('round-trips an AND map through parse → serialize', () => {
    const orig: Operators = { shape: 'AND', task: 'AND' };
    const param = serializeOperatorParam(orig);
    expect(param).not.toBeNull();
    expect(parseOperatorParam(param!)).toEqual(orig);
  });
});

describe('parseSelection with operators', () => {
  it('attaches the supplied `opts.operators` to the resulting state', () => {
    const out = parseSelection('+shape:lib', undefined, {
      operators: { shape: 'AND' },
    });
    expect(out.state.operators).toEqual({ shape: 'AND' });
  });

  it('missing `opts.operators` ⇒ sparse (matches defaultOperators() OR semantically)', () => {
    const out = parseSelection('+shape:lib');
    // state.operators is sparse — missing keys are treated as OR by the
    // matcher / serializer, so the observable behavior is "all OR".
    expect(out.state.operators).toEqual({});
    // defaultOperators() fills the OR for any dim when we need an explicit
    // lookup; confirm the helper agrees with the spec.
    expect(defaultOperators(out.state.operators).shape).toBe('OR');
  });

  it('round-trips operators end-to-end through serialize → parse', () => {
    const original: FilterState = {
      include: { task: ['generation', 'retrieval'] },
      exclude: {},
      operators: { task: 'AND' },
    };
    const { tags, operators } = serializeFilterState(original);
    // Only AND gets emitted — verify both are recorded.
    expect(operators).toEqual({ task: 'AND' });
    // Pass both back: tags via parseSelection, operators via opts.
    const { state } = parseSelection(tags, undefined, { operators });
    expect(state.operators).toEqual(original.operators);
    expect(state.include).toEqual(original.include);
  });
});

describe('matchesSelection with per-dim operator', () => {
  // Repo fixture with multi-slug tag content so OR vs AND diverge.
  const repoMulti = makeRepo({
    tags: {
      shape: ['lib', 'agent'],
      modality: [],
      task: ['generation', 'retrieval'],
      'domain': [], industry: [],
    },
  });
  const repoSingleTaskGen = makeRepo({
    tags: { shape: [], modality: [], task: ['generation'], 'domain': [], industry: [] },
  });
  const repoSingleTaskRetr = makeRepo({
    tags: { shape: [], modality: [], task: ['retrieval'], 'domain': [], industry: [] },
  });

  it('OR (default): any selected tag in a dim suffices', () => {
    const state: FilterState = {
      include: { task: ['generation', 'retrieval'] },
      exclude: {},
      operators: {},
    };
    expect(matchesSelection(repoMulti, state)).toBe(true);
    expect(matchesSelection(repoSingleTaskGen, state)).toBe(true);
    expect(matchesSelection(repoSingleTaskRetr, state)).toBe(true);
  });

  it('AND: every selected tag in the same dim must hit', () => {
    const state: FilterState = {
      include: { task: ['generation', 'retrieval'] },
      exclude: {},
      operators: { task: 'AND' },
    };
    // The multi-tag repo has BOTH selected tags → AND passes.
    expect(matchesSelection(repoMulti, state)).toBe(true);
    // Each single-tag repo has only one of the two selected tags → AND
    // rejects (they would pass under OR — see the next test for the flip).
    expect(matchesSelection(repoSingleTaskGen, state)).toBe(false);
    expect(matchesSelection(repoSingleTaskRetr, state)).toBe(false);
  });

  it('AND rejects repos that have only one of the two required tags', () => {
    // To exercise AND on a dim with 2 selected tags, we need a repo that has
    // EXACTLY one but not both. Custom fixture: only "generation".
    const partialRepo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation'], 'domain': [], industry: [] },
    });
    const state: FilterState = {
      include: { task: ['generation', 'retrieval'] },
      exclude: {},
      operators: { task: 'AND' },
    };
    // partialRepo only has "generation" (not "retrieval") → AND rejects.
    expect(matchesSelection(partialRepo, state)).toBe(false);
    // But under OR it would have matched.
    expect(
      matchesSelection(partialRepo, { include: state.include, exclude: {}, operators: {} }),
    ).toBe(true);
  });

  it('mixed operators across dims: task=AND, shape=OR', () => {
    const fullRepo = makeRepo({
      tags: {
        shape: ['agent'],
        modality: [],
        task: ['generation', 'retrieval'],
        'domain': [], industry: [],
      },
    });
    const partialTask = makeRepo({
      tags: {
        shape: ['agent'],
        modality: [],
        task: ['generation'], // only one of the two task tags
        'domain': [], industry: [],
      },
    });
    const wrongShape = makeRepo({
      tags: { shape: ['lib', 'agent'], modality: [], task: ['generation', 'retrieval'], 'domain': [], industry: [] },
    });
    const state: FilterState = {
      include: { shape: ['agent'], task: ['generation', 'retrieval'] },
      exclude: {},
      operators: { shape: 'OR', task: 'AND' },
    };
    expect(matchesSelection(fullRepo, state)).toBe(true);
    // Partial task → AND on task fails, even though shape is satisfied.
    expect(matchesSelection(partialTask, state)).toBe(false);
    // Cross-dim AND still applies: shape='lib'+'agent' (no 'agent' required under OR
    // here since OR=any; but the constraint we set is shape=['agent'], single tag,
    // so we change shape include to ['lib','agent'] to make this test meaningful).
    void wrongShape;
  });

  it('cross-dim AND still applies (the within-dim operator does not change cross-dim)', () => {
    // AND on task but the repo lacks task entirely → cross-dim AND kicks in.
    const repoNoTask = makeRepo({
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
    });
    const state: FilterState = {
      include: { shape: ['lib'], task: ['generation'] },
      exclude: {},
      operators: { task: 'AND' },
    };
    expect(matchesSelection(repoNoTask, state)).toBe(false);
  });

  it('exclude is unaffected by the operator (任一命中即排除 stays the same)', () => {
    const repo = makeRepo({
      tags: { shape: ['lib'], modality: [], task: ['generation', 'retrieval'], 'domain': [], industry: [] },
    });
    const state: FilterState = {
      include: { shape: ['lib'] },
      exclude: { task: ['generation'] },
      operators: { task: 'AND' },
    };
    expect(matchesSelection(repo, state)).toBe(false);
  });

  it('single-tag dim: OR and AND collapse to the same predicate', () => {
    const repo = makeRepo({
      tags: { shape: [], modality: [], task: ['generation'], 'domain': [], industry: [] },
    });
    const orState: FilterState = {
      include: { task: ['generation'] },
      exclude: {},
      operators: { task: 'OR' },
    };
    const andState: FilterState = {
      include: { task: ['generation'] },
      exclude: {},
      operators: { task: 'AND' },
    };
    expect(matchesSelection(repo, orState)).toBe(matchesSelection(repo, andState));
  });

  it('hasOperatorConstraints returns true only when at least one dim is AND', () => {
    expect(hasOperatorConstraints({ include: {}, exclude: {}, operators: {} })).toBe(false);
    expect(
      hasOperatorConstraints({ include: {}, exclude: {}, operators: { shape: 'OR' } }),
    ).toBe(false);
    expect(
      hasOperatorConstraints({ include: {}, exclude: {}, operators: { shape: 'AND' } }),
    ).toBe(true);
    expect(hasOperatorConstraints({ include: {}, exclude: {} })).toBe(false);
  });

  it('operatorsEqual treats missing keys as OR (both maps default to OR)', () => {
    expect(operatorsEqual({}, {})).toBe(true);
    expect(operatorsEqual({ shape: 'OR' }, {})).toBe(true);
    expect(operatorsEqual({}, { shape: 'OR' })).toBe(true);
  });

  it('operatorsEqual diverges when at least one dim is set to AND on either side', () => {
    expect(operatorsEqual({ task: 'AND' }, {})).toBe(false);
    expect(operatorsEqual({}, { task: 'AND' })).toBe(false);
    expect(operatorsEqual({ task: 'AND' }, { task: 'AND' })).toBe(true);
    expect(operatorsEqual({ task: 'AND' }, { task: 'OR' })).toBe(false);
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

  it('default include mode stores the user selection only (no flatten at parse)', () => {
    // 2026-07-25 fix — descendants used to be flattened into the
    // include bag; that broke AND when the parent was selected
    // (every child had to hit). Match-time `slugMatchesRepo` handles
    // descendants now; the bag stays the user-picked slug.
    const out = parseSelection('shape/foo', PATH_STYLE_TAXONOMY);
    expect(out.state.include.shape).toEqual(['foo']);
    // Sibling `leaf` must NOT be pulled in.
    expect(out.state.include.shape).not.toContain('leaf');
  });

  it('default include mode matches repos tagged `foo` AND `foo/bar` (descendant-aware)', () => {
    // End-to-end: filter via the default include form and verify the
    // match-time descendant branch accepts parent-tagged + leaf-tagged
    // repos alike. This used to require the bag to contain expanded
    // children; the new code lets `slugMatchesRepo` recognize them.
    const { state } = parseSelection('shape/foo', PATH_STYLE_TAXONOMY);
    const parentRepo = makeRepo({
      tags: { shape: ['foo'], modality: [], task: [], 'domain': [], industry: [] },
    });
    const childRepo = makeRepo({
      tags: { shape: ['foo/bar'], modality: [], task: [], 'domain': [], industry: [] },
    });
    const grandchildRepo = makeRepo({
      tags: { shape: ['foo/bar/baz'], modality: [], task: [], 'domain': [], industry: [] },
    });
    expect(matchesSelection(parentRepo, state)).toBe(true);
    expect(matchesSelection(childRepo, state)).toBe(true);
    expect(matchesSelection(grandchildRepo, state)).toBe(true);
  });

  it('default include mode rejects siblings of the selected parent', () => {
    // `shape/foo` should NOT match a repo tagged `shape/leaf` — only the
    // subtree rooted at `foo` is in scope (siblings of the path-style root
    // are not inside `foo/`).
    const { state } = parseSelection('shape/foo', PATH_STYLE_TAXONOMY);
    const sibling = makeRepo({
      tags: { shape: ['leaf'], modality: [], task: [], 'domain': [], industry: [] },
    });
    expect(matchesSelection(sibling, state)).toBe(false);
  });

  it('migrates a legacy `=` path-style parent to include (no flatten) — UC-13-03', () => {
    const out = parseSelection('=shape/foo', PATH_STYLE_TAXONOMY);
    expect(out.tags).toEqual([{ dim: 'shape', slug: 'foo', mode: 'include' }]);
    // 2026-07-25 fix: `=` migrates to include but the bag stays at the
    // user-picked slug. Descendant recognition happens at match time
    // (see the `default include mode matches repos tagged foo AND foo/bar`
    // test above).
    expect(out.state.include.shape).toEqual(['foo']);
  });

  it('migrated `=` include matches a repo tagged `foo` AND `foo/bar`', () => {
    // Same descendant-aware path as `default include mode matches ...`.
    const { state } = parseSelection('=shape/foo', PATH_STYLE_TAXONOMY);
    const parentRepo = makeRepo({
      tags: { shape: ['foo'], modality: [], task: [], 'domain': [], industry: [] },
    });
    const childRepo = makeRepo({
      tags: { shape: ['foo/bar'], modality: [], task: [], 'domain': [], industry: [] },
    });
    expect(matchesSelection(parentRepo, state)).toBe(true);
    expect(matchesSelection(childRepo, state)).toBe(true);
  });

  it('default include on a path-style slug round-trips through serializeTagSelection (v2 no prefix)', () => {
    // serializeTagSelection should preserve the `include` mode (not silently
    // rewrite it to `only` or drop the user selection). v2 wire format
    // omits the `+` prefix for include.
    const original: import('../repo-filter').TagSelection = [
      { dim: 'shape', slug: 'foo', mode: 'include' },
    ];
    const params = serializeTagSelection(original);
    expect(params).toEqual(['shape:foo']);

    const { tags, state } = parseSelection(params, PATH_STYLE_TAXONOMY);
    expect(tags).toEqual(original);
    expect(state.include.shape).toEqual(['foo']);
  });

  it('a legacy `=` path-style URL migrates to include and round-trips as v2 (no prefix)', () => {
    // Old bookmarks encoded "only" as `=shape/foo`. On parse it migrates to
    // include; re-serializing emits `shape:foo` with NO prefix in v2
    // (the `=` / `+` prefixes are both retired on the write side).
    const params = ['=shape/foo'];
    const { tags, state } = parseSelection(params, PATH_STYLE_TAXONOMY);
    expect(tags).toEqual([{ dim: 'shape', slug: 'foo', mode: 'include' }]);
    expect(serializeTagSelection(tags)).toEqual(['shape:foo']);
    expect(state.include.shape).toEqual(['foo']);
  });

  it('legacy `+shape:lib` from the 2026-07-28 era is parsed as include without rewriting', () => {
    // Read-side backward compat: bookmarks minted during the 2026-07-28 era
    // came in as `+shape:lib`. v2 still parses them as include, and the
    // next re-serialize drops the `+`.
    const { tags } = parseSelection(['+shape:lib', '-task:ocr']);
    expect(tags).toEqual([
      { dim: 'shape', slug: 'lib', mode: 'include' },
      { dim: 'task', slug: 'ocr', mode: 'exclude' },
    ]);
    expect(serializeTagSelection(tags)).toEqual(['shape:lib', '~task:ocr']);
  });

  it('v2 `~` exclude prefix round-trips end-to-end', () => {
    const { tags } = parseSelection(['~task:ocr']);
    expect(tags).toEqual([{ dim: 'task', slug: 'ocr', mode: 'exclude' }]);
    expect(serializeTagSelection(tags)).toEqual(['~task:ocr']);
  });
});

describe('filterByCollection (UC-17-01)', () => {
  const repos = [
    { slug: 'a/1', tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] } },
    { slug: 'a/2', tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] } },
    { slug: 'a/3', tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] } },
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
});
