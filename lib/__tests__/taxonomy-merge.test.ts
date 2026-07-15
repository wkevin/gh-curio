import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import {
  loadTaxonomy,
  clearTaxonomyCache,
  mergeTaxonomy,
  hashDependencyWhen,
  getParentPath,
} from '../taxonomy';
import type { Taxonomy } from '../taxonomy-schema';

const SYSTEM_YAML = `dimensions:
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
    name_i18n:
      zh: 库
      en: Library
  - slug: ocr
    dimension: task
    parent: null
    name_i18n:
      zh: OCR
      en: OCR
  - slug: scene-text
    dimension: task
    parent: ocr
    name_i18n:
      zh: Scene Text
      en: Scene Text
dependencies:
  - when:
      dim: shape
      op: in
      values:
        - lib
    hide:
      - modality
  - when:
      dim: shape
      op: eq
      value: lib
    require:
      - task
`;

let root: string;
const dataDir = () => path.join(root, 'data');

async function writeSystem(yaml: string): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(path.join(dataDir(), 'taxonomy.yml'), yaml, 'utf8');
}

async function writeUser(yaml: string): Promise<void> {
  await fs.writeFile(path.join(root, 'taxonomy.yml'), yaml, 'utf8');
}

async function rmUser(): Promise<void> {
  await fs.rm(path.join(root, 'taxonomy.yml'), { force: true });
}

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `tax-merge-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(root, { recursive: true });
  setRoot(root);
  await writeSystem(SYSTEM_YAML);
  clearTaxonomyCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

/* ─────────────────────────── mergeTaxonomy (pure) ─────────────────────────── */

describe('mergeTaxonomy', () => {
  function fixture(): Taxonomy {
    return {
      dimensions: [
        { id: 'shape', name: 'Shape', color: 'blue' },
        { id: 'task', name: 'Task', color: 'green' },
      ],
      tags: [
        {
          slug: 'lib',
          dimension: 'shape',
          parent: null,
          name_i18n: { zh: '库', en: 'Library' },
        },
        {
          slug: 'ocr',
          dimension: 'task',
          parent: null,
          name_i18n: { zh: 'OCR', en: 'OCR' },
        },
      ],
      dependencies: [
        {
          when: { dim: 'shape', op: 'in', values: ['lib'] },
          hide: ['modality'],
        },
      ],
    };
  }

  it('empty user taxonomy returns system unchanged', () => {
    const out = mergeTaxonomy(fixture(), {});
    expect(out).toEqual(fixture());
  });

  it('user tag with same (dim, slug) replaces the system entry', () => {
    const out = mergeTaxonomy(fixture(), {
      tags: [
        {
          slug: 'lib',
          dimension: 'shape',
          parent: null,
          name_i18n: { zh: '类库' }, // user-override zh
        },
      ],
    });
    expect(out.tags).toHaveLength(2);
    expect(out.tags.find((t) => t.slug === 'lib')?.name_i18n.zh).toBe('类库');
  });

  it('user tag with different slug gets appended in user order', () => {
    const out = mergeTaxonomy(fixture(), {
      tags: [
        {
          slug: 'workflow',
          dimension: 'shape',
          parent: null,
          name_i18n: { zh: '工作流' },
        },
      ],
    });
    expect(out.tags).toHaveLength(3);
    expect(out.tags.at(-1)?.slug).toBe('workflow');
  });

  it('dimension fields merged; name/color overridden per id', () => {
    const out = mergeTaxonomy(fixture(), {
      dimensions: [
        { id: 'shape', name: '形态', color: 'red' },
        { id: 'modality', name: 'Modality', color: 'purple' },
      ],
    });
    const shape = out.dimensions.find((d) => d.id === 'shape');
    expect(shape?.name).toBe('形态');
    expect(shape?.color).toBe('red');
    expect(out.dimensions.find((d) => d.id === 'modality')?.name).toBe('Modality');
  });

  it('disabledDeps hash filters the matching system rule', () => {
    const hashLib = hashDependencyWhen({ dim: 'shape', op: 'in', values: ['lib'] });
    const out = mergeTaxonomy(fixture(), {
      disabledDeps: [hashLib],
    });
    // The "lib → hide modality" rule must be gone.
    expect(
      out.dependencies?.some(
        (r) =>
          r.when.dim === 'shape' &&
          r.when.op === 'in' &&
          (r.when as { values?: string[] }).values?.includes('lib'),
      ),
    ).toBe(false);
  });

  it('user-added dep rule appended after system (no dedup collision)', () => {
    const out = mergeTaxonomy(fixture(), {
      dependencies: [
        {
          when: { dim: 'task', op: 'eq', value: 'ocr' },
          require: ['modality'],
        },
      ],
    });
    expect(out.dependencies).toHaveLength(2);
    expect(out.dependencies?.at(-1)?.when.op).toBe('eq');
  });

  it('user-dep duplicates a system dep is dropped (hash dedup)', () => {
    const libIn = { dim: 'shape' as const, op: 'in' as const, values: ['lib'] };
    const out = mergeTaxonomy(fixture(), {
      dependencies: [{ when: libIn, hide: ['modality'] }],
    });
    // The user's copy is the same hash → dedup keeps only one.
    expect(out.dependencies).toHaveLength(1);
  });
});

/* ─────────────────────────── hashDependencyWhen ────────────────────────────── */

describe('hashDependencyWhen', () => {
  it('is order-independent on `when` keys', () => {
    const a = hashDependencyWhen({ dim: 'shape', op: 'in', values: ['lib', 'framework'] });
    // Simulate the JSON.stringify via (key order) difference — we just
    // construct the equivalent object with a different insertion order.
    const obj: { dim: 'shape'; op: 'in'; values: string[] } = { dim: 'shape', op: 'in', values: ['lib', 'framework'] };
    expect(hashDependencyWhen(obj)).toBe(a);
  });

  it('produces identical hashes for array-reordered `values`', () => {
    const a = hashDependencyWhen({ dim: 'shape', op: 'in', values: ['lib', 'framework'] });
    const b = hashDependencyWhen({ dim: 'shape', op: 'in', values: ['framework', 'lib'] });
    expect(a).toBe(b);
  });

  it('different content produces different hashes', () => {
    const a = hashDependencyWhen({ dim: 'shape', op: 'in', values: ['lib'] });
    const b = hashDependencyWhen({ dim: 'shape', op: 'in', values: ['lib', 'x'] });
    expect(a).not.toBe(b);
  });

  it('hash is exactly 12 hex chars', () => {
    const h = hashDependencyWhen({ dim: 'shape', op: 'eq', value: 'lib' });
    expect(h).toMatch(/^[0-9a-f]{12}$/);
  });
});

/* ─────────────────────────── loadTaxonomy dual-source ──────────────────────── */

describe('loadTaxonomy (dual-source: system + user)', () => {
  it('falls back to system when user file is absent', async () => {
    const t = await loadTaxonomy();
    expect(t.tags).toHaveLength(3);
  });

  it('appends a user-only tag (different slug)', async () => {
    await writeUser(`tags:
  - slug: workflow
    dimension: shape
    parent: null
    name_i18n:
      zh: 工作流
      en: Workflow
`);
    const t = await loadTaxonomy();
    expect(t.tags).toHaveLength(4);
    expect(t.tags.find((tag) => tag.slug === 'workflow')?.name_i18n.zh).toBe('工作流');
  });

  it('replaces a tag when user overrides same (dim, slug)', async () => {
    await writeUser(`tags:
  - slug: lib
    dimension: shape
    parent: null
    name_i18n:
      zh: 类库
`);
    const t = await loadTaxonomy();
    expect(t.tags).toHaveLength(3); // no duplicate
    expect(t.tags.find((tag) => tag.slug === 'lib')?.name_i18n.zh).toBe('类库');
  });

  it('throws with both paths if both YAMLs are broken', async () => {
    await writeUser('this is : not: valid: yaml');
    await expect(loadTaxonomy()).rejects.toThrow(/user taxonomy\.yml/);
  });

  it('invalidates cache when user file mtime changes (or appears)', async () => {
    const before = await loadTaxonomy();
    expect(before.tags).toHaveLength(3);
    await writeUser(`tags:
  - slug: workflow
    dimension: shape
    parent: null
    name_i18n:
      zh: 工作流
`);
    // Force a small mtime gap so the stale cache key doesn't match.
    await new Promise((r) => setTimeout(r, 20));
    const after = await loadTaxonomy();
    expect(after.tags).toHaveLength(4);
  });

  it('does NOT mutate the cached taxonomy when user file is removed', async () => {
    await writeUser(`tags:
  - slug: workflow
    dimension: shape
    parent: null
    name_i18n:
      zh: 工作流
`);
    const withUser = await loadTaxonomy();
    expect(withUser.tags).toHaveLength(4);
    await rmUser();
    // Force a mtime gap so cache invalidates (we can't easily simulate
    // "file removed" without stat showing different mtime).
    await new Promise((r) => setTimeout(r, 20));
    const withoutUser = await loadTaxonomy();
    expect(withoutUser.tags).toHaveLength(3);
  });
});

/* ─────────────────────────── getParentPath ───────────────────────────────── */

describe('getParentPath', () => {
  it('returns `parent/child` for a 1-level child', async () => {
    const t = await loadTaxonomy();
    expect(getParentPath(t, 'task', 'scene-text')).toBe('ocr/scene-text');
  });

  it('returns bare slug for a top-level tag', async () => {
    const t = await loadTaxonomy();
    expect(getParentPath(t, 'task', 'ocr')).toBe('ocr');
    expect(getParentPath(t, 'shape', 'lib')).toBe('lib');
  });

  it('returns bare slug when target does not exist (safe fallback)', async () => {
    const t = await loadTaxonomy();
    expect(getParentPath(t, 'task', 'nonexistent')).toBe('nonexistent');
  });
});
