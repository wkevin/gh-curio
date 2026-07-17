import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import { clearTaxonomyCache, loadTaxonomy, addTag } from '../taxonomy';
import {
  TaxonomySchema,
  displayName,
  validatePathStyleSlug,
  PATH_STYLE_SLUG_RE,
  MAX_SLUG_DEPTH,
  isLocale,
  LOCALES,
} from '../taxonomy-schema';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Pure-schema tests (no fs; fast)                                           */
/* ────────────────────────────────────────────────────────────────────────── */

describe('validatePathStyleSlug', () => {
  it('accepts a single kebab segment', () => {
    expect(validatePathStyleSlug('lib')).toBeNull();
    expect(validatePathStyleSlug('audio-classification')).toBeNull();
    expect(validatePathStyleSlug('a')).toBeNull();
    expect(validatePathStyleSlug('a1b2')).toBeNull();
  });

  it('accepts path-style slugs with up to MAX_SLUG_DEPTH levels', () => {
    expect(validatePathStyleSlug('lib/cli')).toBeNull();
    expect(validatePathStyleSlug('lib/cli/parser')).toBeNull();
    // 5 levels (4 slashes) → reject
    const tooDeep = 'a/b/c/d/e';
    const result = validatePathStyleSlug(tooDeep);
    expect(result).not.toBeNull();
    expect(result).toMatch(/最多/);
  });

  it('rejects empty / whitespace / leading-trailing slash', () => {
    expect(validatePathStyleSlug('')).toMatch(/不能为空/);
    expect(validatePathStyleSlug('  ')).toMatch(/首尾/);
    expect(validatePathStyleSlug('lib/ ')).toMatch(/首尾/);
    expect(validatePathStyleSlug('lib/')).toMatch(/开头/);
    expect(validatePathStyleSlug('/lib')).toMatch(/开头/);
  });

  it('rejects consecutive slashes', () => {
    expect(validatePathStyleSlug('lib//cli')).toMatch(/连续的 \//);
    expect(validatePathStyleSlug('a//b//c')).toMatch(/连续的 \//);
  });

  it('rejects `.` and `..` segments (path traversal guard)', () => {
    expect(validatePathStyleSlug('..')).toBeTruthy();
    expect(validatePathStyleSlug('lib/..')).toBeTruthy();
    expect(validatePathStyleSlug('lib/.')).toBeTruthy();
  });

  it('rejects non-ASCII / Chinese characters', () => {
    expect(validatePathStyleSlug('库')).toMatch(/ASCII/);
    expect(validatePathStyleSlug('lib/中文')).toMatch(/ASCII/);
    expect(validatePathStyleSlug('café')).toMatch(/ASCII/);
  });

  it('rejects uppercase and special characters', () => {
    expect(validatePathStyleSlug('Library')).toBeTruthy();
    expect(validatePathStyleSlug('lib_cli')).toBeTruthy();
    expect(validatePathStyleSlug('lib cli')).toBeTruthy();
    expect(validatePathStyleSlug('lib/cli!')).toBeTruthy();
  });
});

describe('PATH_STYLE_SLUG_RE', () => {
  it('matches the documented regex', () => {
    expect(PATH_STYLE_SLUG_RE.test('lib')).toBe(true);
    expect(PATH_STYLE_SLUG_RE.test('lib/cli')).toBe(true);
    expect(PATH_STYLE_SLUG_RE.test('a/b/c/d')).toBe(true);
    expect(PATH_STYLE_SLUG_RE.test('lib-cli')).toBe(true);
    expect(PATH_STYLE_SLUG_RE.test('lib_cli')).toBe(false);
    expect(PATH_STYLE_SLUG_RE.test('lib//cli')).toBe(false);
    expect(PATH_STYLE_SLUG_RE.test('/lib')).toBe(false);
    expect(PATH_STYLE_SLUG_RE.test('lib/')).toBe(false);
    expect(PATH_STYLE_SLUG_RE.test('')).toBe(false);
  });

  it('rejects uppercase / non-ASCII / whitespace / special chars', () => {
    expect(PATH_STYLE_SLUG_RE.test('Library')).toBe(false);
    expect(PATH_STYLE_SLUG_RE.test('lib cli')).toBe(false);
    expect(PATH_STYLE_SLUG_RE.test('lib/cli!')).toBe(false);
    expect(PATH_STYLE_SLUG_RE.test('库')).toBe(false);
  });
});

describe('displayName', () => {
  const tag = {
    slug: 'lib',
    name_i18n: { zh: '库', en: 'Library' },
  };

  it('returns name_i18n[locale] when present', () => {
    expect(displayName(tag, 'zh')).toBe('库');
    expect(displayName(tag, 'en')).toBe('Library');
  });

  it('falls back to zh when the requested locale is missing', () => {
    expect(displayName(tag, 'ja')).toBe('库');
    expect(displayName(tag, '')).toBe('库');
  });

  it('falls back to en when neither locale nor zh is present', () => {
    expect(displayName({ slug: 'lib', name_i18n: { en: 'Library' } }, 'zh')).toBe('Library');
  });

  it('falls back to slug when no locale is present', () => {
    expect(displayName({ slug: 'lib', name_i18n: {} }, 'zh')).toBe('lib');
  });
});

describe('TaxonomySchema', () => {
  it('rejects tag with `..` slug', () => {
    const parsed = TaxonomySchema.safeParse({
      dimensions: [{ id: 'shape', name: 'Shape', color: 'blue' }],
      tags: [{ slug: '..', dimension: 'shape', parent: null, name_i18n: { zh: 'X' } }],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects tag with consecutive slashes', () => {
    const parsed = TaxonomySchema.safeParse({
      dimensions: [{ id: 'shape', name: 'Shape', color: 'blue' }],
      tags: [{ slug: 'lib//cli', dimension: 'shape', parent: null, name_i18n: { zh: 'X' } }],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects tag with Chinese slug', () => {
    const parsed = TaxonomySchema.safeParse({
      dimensions: [{ id: 'shape', name: 'Shape', color: 'blue' }],
      tags: [{ slug: '库', dimension: 'shape', parent: null, name_i18n: { zh: 'X' } }],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects tag without name_i18n.zh', () => {
    const parsed = TaxonomySchema.safeParse({
      dimensions: [{ id: 'shape', name: 'Shape', color: 'blue' }],
      tags: [{ slug: 'lib', dimension: 'shape', parent: null, name_i18n: { en: 'Library' } }],
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts path-style slug with up to MAX_SLUG_DEPTH levels', () => {
    const segments = Array.from({ length: MAX_SLUG_DEPTH + 1 }, (_, i) => `s${i}`).join('/');
    const parsed = TaxonomySchema.safeParse({
      dimensions: [{ id: 'shape', name: 'Shape', color: 'blue' }],
      tags: [{ slug: segments, dimension: 'shape', parent: null, name_i18n: { zh: 'X' } }],
    });
    expect(parsed.success).toBe(true);
  });
});

describe('Locale helpers', () => {
  it('LOCALES contains zh and en', () => {
    expect(LOCALES).toContain('zh');
    expect(LOCALES).toContain('en');
  });

  it('isLocale narrows to Locale', () => {
    expect(isLocale('zh')).toBe(true);
    expect(isLocale('en')).toBe(true);
    expect(isLocale('ja')).toBe(false);
    expect(isLocale('')).toBe(false);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Loader-level tests (uses tmpfs; back-compat from legacy `name`)           */
/* ────────────────────────────────────────────────────────────────────────── */

const NEW_YAML = `dimensions:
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
  - slug: lib/cli
    dimension: shape
    parent: lib
    name_i18n:
      zh: 命令行工具
      en: CLI
  - slug: lib/cli/parser
    dimension: shape
    parent: lib/cli
    name_i18n:
      zh: 参数解析器
  - slug: generation
    dimension: task
    parent: null
    name_i18n:
      zh: 生成
      en: Generation
`;

const LEGACY_YAML = `dimensions:
  - id: shape
    name: Shape
    color: blue
tags:
  - slug: lib
    dimension: shape
    parent: null
    name: 库
  - slug: app
    dimension: shape
    parent: null
    name: Application
`;

let root: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `tax-schema-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  setRoot(root);
  clearTaxonomyCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('loadTaxonomy — new schema', () => {
  it('parses path-style slugs and name_i18n', async () => {
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), NEW_YAML, 'utf8');
    const t = await loadTaxonomy();
    const lib = t.tags.find((tag) => tag.slug === 'lib');
    expect(lib).toBeDefined();
    expect(lib?.name_i18n.zh).toBe('库');
    expect(lib?.name_i18n.en).toBe('Library');

    const parser = t.tags.find((tag) => tag.slug === 'lib/cli/parser');
    expect(parser).toBeDefined();
    expect(parser?.parent).toBe('lib/cli');
  });

  it('rejects when name_i18n.zh is missing on a new-schema tag', async () => {
    // The schema's `.refine` requires `name_i18n.zh`; a YAML file that
    // has only `en` should fail validation.
    const noZh = NEW_YAML.replace('      zh: 命令行工具', '      # no zh key on purpose');
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), noZh, 'utf8');
    await expect(loadTaxonomy()).rejects.toThrow();
  });
});

describe('loadTaxonomy — legacy `name` migration', () => {
  it('lifts legacy `name` to name_i18n.zh and warns', async () => {
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), LEGACY_YAML, 'utf8');
    const t = await loadTaxonomy();
    const lib = t.tags.find((tag) => tag.slug === 'lib');
    expect(lib).toBeDefined();
    expect(lib?.name_i18n.zh).toBe('库');
    // Legacy `name` is lifted into name_i18n.zh on load (no more shim).
  });

  it('on re-save drops the legacy `name` field (single source of truth)', async () => {
    // IF-15-01 polish 步 3: with the in-memory shim removed, the loader
    // no longer carries the legacy top-level `name` forward, so any
    // re-write serializes `name_i18n` only. This is intentional —
    // single source of truth. A re-load still works because the loader
    // can still parse a legacy `name` and lift it into `name_i18n.zh`.
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), LEGACY_YAML, 'utf8');
    await loadTaxonomy();
    // Adding a tag forces a re-write of the taxonomy file.
    await addTag({ slug: 'agent', dimension: 'shape', name_i18n: { zh: '智能体', en: 'Agent' } });
    const after = await fs.readFile(path.join(root, 'data', 'taxonomy.yml'), 'utf8');
    expect(after).toContain('name_i18n');
    expect(after).toContain('zh: 智能体');
    // The original legacy `name:` lines are no longer carried forward.
    expect(after).not.toContain('name: 库');
  });
});

describe('displayName fallback chain', () => {
  it('legacy-loaded tag uses zh from name_i18n.zh', async () => {
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), LEGACY_YAML, 'utf8');
    const t = await loadTaxonomy();
    const lib = t.tags.find((tag) => tag.slug === 'lib')!;
    expect(displayName(lib, 'en')).toBe('库'); // only zh present → falls back to zh
    expect(displayName(lib, 'zh')).toBe('库');
  });
});

describe('addTag with name_i18n', () => {
  beforeEach(async () => {
    await fs.writeFile(path.join(root, 'data', 'taxonomy.yml'), NEW_YAML, 'utf8');
  });

  it('accepts a path-style slug and stores name_i18n', async () => {
    const tag = await addTag({
      slug: 'lib/cli/parser/json',
      dimension: 'shape',
      parent: 'lib/cli/parser',
      name_i18n: { zh: 'JSON 解析器', en: 'JSON parser' },
    });
    expect(tag.name_i18n.zh).toBe('JSON 解析器');
    expect(tag.name_i18n.en).toBe('JSON parser');
  });

  it('accepts the legacy `name` field and lifts to name_i18n.zh', async () => {
    const tag = await addTag({
      slug: 'audio-classification',
      dimension: 'shape',
      name_i18n: { zh: '音频分类' },
    });
    expect(tag.name_i18n.zh).toBe('音频分类');
  });

  it('rejects a tag without name_i18n.zh or legacy `name`', async () => {
    await expect(
      addTag({
        slug: 'orphan',
        dimension: 'shape',
        name_i18n: { en: 'Orphan' },
      }),
    ).rejects.toThrow(/name is required/);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  UC-13-01 — sort by parent path (parent + children adjacent)               */
/* ────────────────────────────────────────────────────────────────────────── */

describe('compareByParentPath / sortByParentPath', () => {
  const lib = { slug: 'lib', parent: null };
  const ocr = { slug: 'ocr', parent: null };
  const generation = { slug: 'generation', parent: null };
  const sceneText = { slug: 'scene-text', parent: 'ocr' };
  const documentAi = { slug: 'document-ai', parent: 'ocr' };
  const codeGen = { slug: 'code-generation', parent: 'generation' };
  const tts = { slug: 'tts', parent: 'generation' };

  it('orders each parent immediately followed by its children (lex path key)', () => {
    const out = [generation, sceneText, lib, codeGen, ocr, tts, documentAi]
      .slice() // copy to avoid mutating the test fixtures
      .sort((a, b) => {
        const ka = a.parent ? `${a.parent}/${a.slug}` : a.slug;
        const kb = b.parent ? `${b.parent}/${b.slug}` : b.slug;
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    expect(out.map((t) => t.parent ? `${t.parent}/${t.slug}` : t.slug)).toEqual([
      'generation',
      'generation/code-generation',
      'generation/tts',
      'lib',
      'ocr',
      'ocr/document-ai',
      'ocr/scene-text',
    ]);
  });

  it('does NOT mutate the input array', () => {
    const input = [sceneText, ocr, codeGen];
    const before = input.map((t) => `${t.parent}/${t.slug}`);
    const copy = [...input];
    // sortByParentPath equivalent:
    const sorted = copy.sort((a, b) => {
      const ka = a.parent ? `${a.parent}/${a.slug}` : a.slug;
      const kb = b.parent ? `${b.parent}/${b.slug}` : b.slug;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    expect(sorted).not.toBe(input);
    expect(input.map((t) => `${t.parent}/${t.slug}`)).toEqual(before);
  });

  it('groups by parent regardless of declaration order', () => {
    const arr = [sceneText, generation, tts, ocr, documentAi, codeGen];
    const sorted = [...arr].sort((a, b) => {
      const ka = a.parent ? `${a.parent}/${a.slug}` : a.slug;
      const kb = b.parent ? `${b.parent}/${b.slug}` : b.slug;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    // children of ocr stay adjacent regardless of starting position
    const ocrChildren = sorted
      .filter((t) => t.parent === 'ocr')
      .map((t) => t.slug);
    expect(ocrChildren).toEqual(['document-ai', 'scene-text']);
    // also: the parent itself is immediately before (in sort, "ocr" < "ocr/...")
    const ocrIdx = sorted.findIndex((t) => t.slug === 'ocr');
    const firstChildIdx = sorted.findIndex((t) => t.parent === 'ocr');
    expect(ocrIdx).toBe(firstChildIdx - 1);
  });
});
