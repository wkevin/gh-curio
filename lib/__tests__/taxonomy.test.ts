import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot, getRoot } from '../path';
import {
  loadTaxonomy,
  listTags,
  getTag,
  validateTagExists,
  buildTagTree,
  addTag,
  removeTag,
  clearTaxonomyCache,
} from '../taxonomy';

const SAMPLE_YAML = `dimensions:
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
  - slug: agent
    dimension: shape
    parent: null
    name_i18n:
      zh: 智能体
      en: Agent
  - slug: generation
    dimension: task
    parent: null
    name_i18n:
      zh: 生成
      en: Generation
  - slug: image-generation
    dimension: task
    parent: generation
    name_i18n:
      zh: 图像生成
      en: Image Generation
`;

let root: string;

beforeEach(async () => {
  root = path.join(tmpdir(), `tax-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), SAMPLE_YAML, 'utf8');
  setRoot(root);
  clearTaxonomyCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('loadTaxonomy', () => {
  it('parses the sample taxonomy', async () => {
    const t = await loadTaxonomy();
    expect(t.dimensions).toHaveLength(2);
    expect(t.tags).toHaveLength(4);
  });

  it('rejects parent references that point to missing slugs', async () => {
    const bad = SAMPLE_YAML.replace(
      'parent: generation',
      'parent: nonexistent',
    );
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), bad, 'utf8');
    clearTaxonomyCache();
    await expect(loadTaxonomy()).rejects.toThrow(/missing parent/);
  });
});

describe('loadTaxonomy — legacy `name` migration', () => {
  it('lifts legacy `name` to name_i18n.zh', async () => {
    const legacy = `dimensions:
  - id: shape
    name: Shape
    color: blue
tags:
  - slug: lib
    dimension: shape
    parent: null
    name: 库
`;
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), legacy, 'utf8');
    clearTaxonomyCache();
    const t = await loadTaxonomy();
    const lib = t.tags.find((tag) => tag.slug === 'lib');
    expect(lib?.name_i18n.zh).toBe('库');
    expect(lib?.name).toBe('库');
  });
});

describe('listTags / getTag / validateTagExists', () => {
  it('lists all tags', async () => {
    const tags = await listTags();
    expect(tags).toHaveLength(4);
  });

  it('filters by dimension', async () => {
    const shapeTags = await listTags('shape');
    expect(shapeTags.every((t) => t.dimension === 'shape')).toBe(true);
    expect(shapeTags).toHaveLength(2);
  });

  it('finds a tag by dimension+slug', async () => {
    const tag = await getTag('task', 'image-generation');
    expect(tag?.name).toBe('图像生成'); // legacy shim → name_i18n.zh
    expect(tag?.name_i18n.zh).toBe('图像生成');
    expect(tag?.name_i18n.en).toBe('Image Generation');
    expect(tag?.parent).toBe('generation');
  });

  it('returns undefined for unknown tag', async () => {
    expect(await getTag('shape', 'nope')).toBeUndefined();
  });

  it('validateTagExists returns boolean', async () => {
    expect(await validateTagExists('shape', 'lib')).toBe(true);
    expect(await validateTagExists('shape', 'nope')).toBe(false);
  });
});

describe('buildTagTree', () => {
  it('nests children under their parents', async () => {
    const t = await loadTaxonomy();
    const tree = buildTagTree(t, 'task');
    expect(tree).toHaveLength(1);
    expect(tree[0].tag.slug).toBe('generation');
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].tag.slug).toBe('image-generation');
  });

  it('returns roots for a dimension with no hierarchy', async () => {
    const t = await loadTaxonomy();
    const tree = buildTagTree(t, 'shape');
    expect(tree).toHaveLength(2);
    expect(tree.every((n) => n.children.length === 0)).toBe(true);
  });
});

describe('addTag / removeTag', () => {
  it('adds a new tag and persists it', async () => {
    const tag = await addTag({
      slug: 'new-tag',
      dimension: 'shape',
      name: 'New Tag',
    });
    expect(tag.slug).toBe('new-tag');
    clearTaxonomyCache();
    const tags = await listTags('shape');
    expect(tags.some((t) => t.slug === 'new-tag')).toBe(true);
  });

  it('rejects duplicate (dimension, slug)', async () => {
    await expect(
      addTag({ slug: 'lib', dimension: 'shape', name: 'Duplicate' }),
    ).rejects.toThrow(/already exists/);
  });

  it('rejects a parent that does not exist', async () => {
    await expect(
      addTag({ slug: 'child', dimension: 'shape', name: 'C', parent: 'nonexistent' }),
    ).rejects.toThrow(/Parent tag not found/);
  });

  it('removes a tag and persists', async () => {
    await removeTag('shape', 'agent');
    clearTaxonomyCache();
    expect(await getTag('shape', 'agent')).toBeUndefined();
  });

  it('refuses to remove a tag that has children', async () => {
    await expect(removeTag('task', 'generation')).rejects.toThrow(/parent of at least one/);
  });
});

describe('setRoot / getRoot', () => {
  it('round-trips the root override', () => {
    setRoot('/tmp/whatever');
    expect(getRoot()).toBe('/tmp/whatever');
    // restore for cleanup
    setRoot(root);
  });
});
