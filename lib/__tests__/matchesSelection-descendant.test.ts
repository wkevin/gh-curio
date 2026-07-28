// @vitest-environment node
/**
 * IF-23-01 / 2026-07-25 — regression test for the "AI and framework
 * 选不上" bug where selecting a parent slug (e.g. `ai`) in the sidebar
 * AND-tagged with another dim member (e.g. `artifact/framework`)
 * short-circuited the per-dim AND match because the flat include bag
 * contained the parent slug itself (`ai`) but the tagged repo only
 * carried the leaf (`ai/02-skill`).
 *
 * The fix routes matching through `slugMatchesRepo`, which recognizes
 * that a filter parent slug is satisfied by any descendant in the
 * repo. These tests pin the contract so the descendant-aware match
 * can't silently regress.
 */
import { describe, it, expect } from 'vitest';
import {
  collectDescendants,
  filterRepos,
  matchesSelection,
  parseSelection,
} from '../repo-filter';
import type { Taxonomy } from '../taxonomy-schema';
import type { RepoSummary } from '../repo-store';

const taxonomy: Taxonomy = {
  dimensions: [
    { id: 'shape', name: 'Shape' },
    { id: 'modality', name: 'Modality' },
    { id: 'task', name: 'Task' },
    { id: 'domain', name: 'Domain' },
  ],
  tags: [
    // shape — path-style slugs from the production taxonomy model.
    { dimension: 'shape', slug: 'ai', name_i18n: { zh: 'AI', en: 'AI' } },
    { dimension: 'shape', slug: 'ai/01-agent', name_i18n: { zh: 'Agent', en: 'Agent' } },
    { dimension: 'shape', slug: 'ai/02-skill', name_i18n: { zh: 'Skill', en: 'Skill' } },
    { dimension: 'shape', slug: 'ai/03-mcp', name_i18n: { zh: 'MCP', en: 'MCP' } },
    { dimension: 'shape', slug: 'artifact/framework', name_i18n: { zh: '框架', en: 'Framework' } },
    { dimension: 'shape', slug: 'artifact/lib', name_i18n: { zh: '库', en: 'Library' } },
  ],
};

const tldraw: RepoSummary = {
  slug: 'tldraw/tldraw',
  title: 'tldraw',
  description: '',
  stars: 0,
  language: null,
  // The user's reported scenario: only leaf-level tags, no parent.
  tags: {
    shape: ['ai/02-skill', 'artifact/framework'],
    modality: [],
    task: [],
    'domain': [], industry: [],
  },
  reviewStatus: 'new',
  priority: 'P2',
  confidence: 'low',
  fetchedAt: '',
  createdAt: '',
};

const frameworkOnly: RepoSummary = {
  ...tldraw,
  slug: 'framework-only',
  tags: { shape: ['artifact/framework'], modality: [], task: [], 'domain': [], industry: [] },
};

const aiParentOnly: RepoSummary = {
  ...tldraw,
  slug: 'ai-parent-only',
  // Repo with just the bare parent slug (no children).
  tags: { shape: ['ai'], modality: [], task: [], 'domain': [], industry: [] },
};

describe('matchesSelection descendant-aware (2026-07-25 bug fix)', () => {
  it('collectDescendants(shape, ai) yields ai + ai/* children', () => {
    expect(collectDescendants(taxonomy, 'shape', 'ai')).toEqual([
      'ai',
      'ai/01-agent',
      'ai/02-skill',
      'ai/03-mcp',
    ]);
  });

  it('parseSelection(?tag=+shape/ai +shape/artifact/framework) keeps the user selections (no flatten)', () => {
    // 2026-07-25 fix — parseSelection no longer inflates the
    // include bag with descendants. The user-picked slugs go in
    // verbatim; matchesSelection defers the descendant recognition
    // to match time via `slugMatchesRepo`. AND then doesn't have to
    // require every ai child to hit — only the user selection.
    const out = parseSelection(
      ['+shape/ai', '+shape/artifact/framework'],
      taxonomy,
    );
    expect(out.state.include.shape).toEqual(['ai', 'artifact/framework']);
  });

  it('OR default: tldraw matches +shape/ai +shape/artifact/framework', () => {
    // The user's reported bug under OR semantics: should match.
    const out = parseSelection(
      ['+shape/ai', '+shape/artifact/framework'],
      taxonomy,
    );
    expect(matchesSelection(tldraw, out.state)).toBe(true);
  });

  it('AND per-dim: tldraw matches +shape/ai +shape/artifact/framework (the bug fix)', () => {
    // Pre-fix: AND with a parent-expanded bag like
    //   [ai, ai/01-agent, ai/02-skill, ai/03-mcp, artifact/framework]
    // required EVERY slug to hit. tldraw only carries ai/02-skill and
    // artifact/framework — `ai ∈ repoSlugs` is false → AND short-
    // circuited. After the fix, slugMatchesRepo recognizes that
    // `ai` is satisfied by the leaf `ai/02-skill`, so the AND branch
    // passes for every entry in the bag.
    const out = parseSelection(
      ['+shape/ai', '+shape/artifact/framework'],
      taxonomy,
      { operators: { shape: 'AND' } },
    );
    expect(matchesSelection(tldraw, out.state)).toBe(true);
  });

  it('AND per-dim: repo with bare parent slug also matches', () => {
    // A repo tagged directly with `ai` (no children) must still
    // satisfy a filter on `ai` under AND — `slugMatchesRepo` allows
    // both the exact match and any descendant path.
    const out = parseSelection(['+shape/ai'], taxonomy, {
      operators: { shape: 'AND' },
    });
    expect(matchesSelection(aiParentOnly, out.state)).toBe(true);
  });

  it('AND per-dim: repo with no relevant shape tag does NOT match', () => {
    // Framework-only repo should NOT satisfy a filter on `ai` under
    // AND — proves we don't over-match.
    const out = parseSelection(['+shape/ai'], taxonomy, {
      operators: { shape: 'AND' },
    });
    expect(matchesSelection(frameworkOnly, out.state)).toBe(false);
  });

  it('filterRepos surface: tldraw survives both OR and AND select flows', () => {
    const tags = ['+shape/ai', '+shape/artifact/framework'];
    const orState = parseSelection(tags, taxonomy).state;
    const andState = parseSelection(tags, taxonomy, { operators: { shape: 'AND' } })
      .state;
    expect(filterRepos([tldraw, frameworkOnly], orState).map((r) => r.slug))
      .toContain('tldraw/tldraw');
    expect(filterRepos([tldraw, frameworkOnly], andState).map((r) => r.slug))
      .toContain('tldraw/tldraw');
  });
});
