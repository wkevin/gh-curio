import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import yaml from 'js-yaml';
import { setRoot } from '../path';
import { clearTaxonomyCache } from '../taxonomy';
import {
  whenMatches,
  evaluateDependencies,
  getVisibleDims,
  getHiddenDims,
  getRequiredDims,
  isLegalCombination,
  bucketsToSelected,
  formatConstraintsForPrompt,
  type DependencyRule,
} from '../tag-dependencies-core';
import { loadDependencies } from '../tag-dependencies';
import { buildUserPrompt } from '../prompts/user';
import type { SuggestInput } from '../llm';
import type { TagBuckets } from '../frontmatter';

/**
 * UC-10-01 / IF-11-01 — dependency-rule evaluation + loader.
 *
 * The v0.4 preset rules:
 *   shape ∈ {lib, framework} → hide: [modality]
 *   shape ∈ {model, dataset} → require: [modality, task]
 *   shape = prompt           → require: [modality, task]
 */

const PRESET: DependencyRule[] = [
  { when: { dim: 'shape', op: 'in', values: ['lib', 'framework'] }, hide: ['modality'] },
  { when: { dim: 'shape', op: 'in', values: ['model', 'dataset'] }, require: ['modality', 'task'] },
  { when: { dim: 'shape', op: 'eq', value: 'prompt' }, require: ['modality', 'task'] },
];

function buckets(over: Partial<TagBuckets> = {}): TagBuckets {
  return { shape: [], modality: [], task: [], 'domain': [], industry: [], ...over };
}

describe('whenMatches', () => {
  it('op:in matches on any overlap', () => {
    expect(whenMatches(PRESET[0]!, ['lib'])).toBe(true);
    expect(whenMatches(PRESET[0]!, ['framework', 'app'])).toBe(true);
    expect(whenMatches(PRESET[0]!, ['app'])).toBe(false);
    expect(whenMatches(PRESET[0]!, [])).toBe(false);
  });

  it('op:eq matches only on exact presence', () => {
    expect(whenMatches(PRESET[2]!, ['prompt'])).toBe(true);
    expect(whenMatches(PRESET[2]!, ['prompt', 'lib'])).toBe(true);
    expect(whenMatches(PRESET[2]!, ['model'])).toBe(false);
  });
});

describe('evaluateDependencies', () => {
  it('hides modality for shape=lib', () => {
    const { hiddenDims, requiredDims } = evaluateDependencies(PRESET, { shape: ['lib'] });
    expect(hiddenDims).toEqual(['modality']);
    expect(requiredDims).toEqual([]);
  });

  it('requires modality+task for shape=model', () => {
    const { hiddenDims, requiredDims } = evaluateDependencies(PRESET, { shape: ['model'] });
    expect(hiddenDims).toEqual([]);
    expect(requiredDims).toEqual(['modality', 'task']);
  });

  it('no rules matched → nothing hidden/required (app has no rule)', () => {
    expect(evaluateDependencies(PRESET, { shape: ['app'] })).toEqual({
      hiddenDims: [],
      requiredDims: [],
    });
  });

  it('empty selection → nothing hidden/required', () => {
    expect(evaluateDependencies(PRESET, {})).toEqual({ hiddenDims: [], requiredDims: [] });
  });

  it('empty rule set → nothing hidden/required (v1 compat)', () => {
    expect(evaluateDependencies([], { shape: ['lib'] })).toEqual({
      hiddenDims: [],
      requiredDims: [],
    });
  });

  it('hide wins over require when both apply to the same dim', () => {
    const rules: DependencyRule[] = [
      { when: { dim: 'shape', op: 'eq', value: 'x' }, hide: ['modality'] },
      { when: { dim: 'shape', op: 'eq', value: 'x' }, require: ['modality'] },
    ];
    const { hiddenDims, requiredDims } = evaluateDependencies(rules, { shape: ['x'] });
    expect(hiddenDims).toEqual(['modality']);
    expect(requiredDims).toEqual([]);
  });
});

describe('getVisibleDims / getHiddenDims / getRequiredDims', () => {
  it('visible dims exclude hidden ones', () => {
    expect(getVisibleDims(PRESET, { shape: ['lib'] })).toEqual([
      'shape',
      'task',
      'domain',
      'industry',
    ]);
    expect(getHiddenDims(PRESET, { shape: ['lib'] })).toEqual(['modality']);
    expect(getRequiredDims(PRESET, { shape: ['model'] })).toEqual(['modality', 'task']);
  });
});

describe('isLegalCombination', () => {
  it('flags a hidden dim carrying a value as illegal', () => {
    // shape=lib hides modality; a modality tag present → illegal.
    expect(isLegalCombination(PRESET, buckets({ shape: ['lib'], modality: ['text'] }))).toBe(false);
    expect(isLegalCombination(PRESET, buckets({ shape: ['lib'] }))).toBe(true);
  });

  it('flags a required dim left empty as illegal', () => {
    // shape=model requires modality+task; missing task → illegal.
    expect(
      isLegalCombination(PRESET, buckets({ shape: ['model'], modality: ['text'] })),
    ).toBe(false);
    expect(
      isLegalCombination(PRESET, buckets({ shape: ['model'], modality: ['text'], task: ['gen'] })),
    ).toBe(true);
  });

  it('a shape with no rule is always legal', () => {
    expect(isLegalCombination(PRESET, buckets({ shape: ['app'], modality: ['text'] }))).toBe(true);
  });
});

describe('formatConstraintsForPrompt (IF-11-02 / UC-10-03)', () => {
  it('emits a HIDDEN clause for shape=lib', () => {
    const text = formatConstraintsForPrompt(PRESET, ['lib']);
    expect(text).toContain("shape: lib");
    expect(text).toContain('Do NOT suggest tags in these dimensions');
    expect(text).toContain('modality');
    expect(text).not.toContain('You SHOULD suggest');
  });

  it('emits a required (SHOULD) clause for shape=model', () => {
    const text = formatConstraintsForPrompt(PRESET, ['model']);
    expect(text).toContain('You SHOULD suggest at least one tag');
    expect(text).toContain('modality');
    expect(text).toContain('task');
  });

  it('returns null when no shape / no rules / no applicable constraint', () => {
    expect(formatConstraintsForPrompt(PRESET, [])).toBeNull();
    expect(formatConstraintsForPrompt([], ['lib'])).toBeNull();
    expect(formatConstraintsForPrompt(PRESET, ['app'])).toBeNull(); // no rule for app
  });
});

describe('buildUserPrompt constraints injection (UC-10-03)', () => {
  const input: SuggestInput = {
    readme: '# Foo',
    topics: [],
    language: 'TypeScript',
    description: 'a lib',
  };

  it('includes the constraints block when provided', () => {
    const constraints = formatConstraintsForPrompt(PRESET, ['lib'])!;
    const prompt = buildUserPrompt(input, 'shape: lib', constraints);
    expect(prompt).toContain('Do NOT suggest tags in these dimensions');
    expect(prompt).toContain('modality');
  });

  it('omits the block when constraints are null/undefined (v1 compat)', () => {
    const prompt = buildUserPrompt(input, 'shape: lib', null);
    expect(prompt).not.toContain('Dimension constraints');
    const prompt2 = buildUserPrompt(input, 'shape: lib');
    expect(prompt2).not.toContain('Dimension constraints');
  });
});

describe('bucketsToSelected', () => {  it('coerces a partial TagBuckets to a complete selection map', () => {
    expect(bucketsToSelected({ shape: ['lib'] } as TagBuckets)).toEqual({
      shape: ['lib'],
      modality: [],
      task: [],
      'domain': [],
      industry: [],
    });
  });
});

describe('loadDependencies (yaml integration)', () => {
  let root: string;

  beforeEach(async () => {
    root = path.join(tmpdir(), `deps-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    await fs.mkdir(path.join(root, 'data'), { recursive: true });
    setRoot(root);
    clearTaxonomyCache();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    clearTaxonomyCache();
  });

  async function writeTaxonomy(obj: unknown): Promise<void> {
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), yaml.dump(obj), 'utf8');
    clearTaxonomyCache();
  }

  const baseDims = [
    { id: 'shape', name: 'S', color: 'blue' },
    { id: 'modality', name: 'M', color: 'purple' },
    { id: 'task', name: 'T', color: 'green' },
    { id: 'domain', name: 'D', color: 'orange' },
  ];
  const baseTags = [
    { slug: 'lib', dimension: 'shape', name_i18n: { zh: '库' } },
  ];

  it('parses the dependencies section', async () => {
    await writeTaxonomy({ dimensions: baseDims, tags: baseTags, dependencies: PRESET });
    const rules = await loadDependencies();
    expect(rules).toHaveLength(3);
    expect(rules[0]!.hide).toEqual(['modality']);
  });

  it('returns [] when the taxonomy has no dependencies section (v1 compat)', async () => {
    await writeTaxonomy({ dimensions: baseDims, tags: baseTags });
    expect(await loadDependencies()).toEqual([]);
  });

  it('rejects a malformed rule (op:in without values)', async () => {
    await writeTaxonomy({
      dimensions: baseDims,
      tags: baseTags,
      dependencies: [{ when: { dim: 'shape', op: 'in' }, hide: ['modality'] }],
    });
    await expect(loadDependencies()).rejects.toThrow(/Invalid taxonomy/);
  });
});
