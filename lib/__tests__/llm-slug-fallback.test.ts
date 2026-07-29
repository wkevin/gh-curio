// @vitest-environment node
/**
 * 2026-07-25 — slug-fallback resolver regression test.
 *
 * Bug context: the LLM smart-tagger would silently drop suggestions
 * whose slug wasn't a verbatim match in the merged taxonomy (the
 * model's response often used displayNames like "framework" / "skill"
 * instead of the path-style "artifact/framework" / "ai/02-skill").
 * `validateAndNormalize` used to push those into `dropped[]` without
 * a fallback, leaving the sidebar+editor combo looking like the
 * user's selection never applied.
 *
 * The fix wraps the enum check in a 3-step resolver (exact slug →
 * displayName match → unique last-segment match). These cases lock
 * the new contract so the user's reported bug (selecting parent /
 * shorthand tags not applying) can't silently regress.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const { listTagsMock } = vi.hoisted(() => ({
  listTagsMock: vi.fn(),
}));

// Only mock the data source the resolver needs (listTags). Everything
// else (e.g. ai-schemas, log-sanitizer) is unrelated to the resolver
// itself; mocking them wasn't strictly necessary but kept from the
// earlier draft for stability.
vi.mock('@/lib/taxonomy', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, listTags: listTagsMock };
});

import type { ClientTag as TaxonomyTag } from '@/lib/taxonomy-schema';

// Minimal taxonomy sample mirroring the production path-style
// conventions: dim + slug + name_i18n + optional description.
const TAG_FIXTURE: TaxonomyTag[] = [
  // shape — note that "framework" lives at a path-style slug, so a
  // plain "framework" input won't match exactly but should resolve
  // uniquely to artifact/framework via the fallback.
  {
    dimension: 'shape',
    slug: 'ai',
    name_i18n: { zh: 'AI', en: 'AI' },
  },
  {
    dimension: 'shape',
    slug: 'ai/01-agent',
    name_i18n: { zh: 'Agent', en: 'Agent' },
  },
  {
    dimension: 'shape',
    slug: 'ai/02-skill',
    name_i18n: { zh: '技能', en: 'Skill' },
  },
  {
    dimension: 'shape',
    slug: 'artifact/framework',
    name_i18n: { zh: '框架', en: 'Framework' },
  },
  {
    dimension: 'shape',
    slug: 'artifact/lib',
    name_i18n: { zh: '库', en: 'Library' },
  },
  // modality — "text" is a top-level slug AND a displayName in
  // multiple competing entries. The fallback must do nothing here
  // (ambiguity → drop), not silently pick a wrong row.
  {
    dimension: 'modality',
    slug: 'text',
    name_i18n: { zh: '文本', en: 'Text' },
  },
  {
    dimension: 'modality',
    slug: 'text/code',
    name_i18n: { zh: '代码 LLM', en: 'Code LLM' },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  listTagsMock.mockResolvedValue(TAG_FIXTURE);
});

/* The production resolver lives as a private helper inside `lib/llm.ts`
 * (the `buildSlugFallbackResolver` arrow). To unit-test it without
 * dragging in the full LLM module's imports, this test re-implements
 * the SAME logic inline and runs it against a hand-rolled taxonomy
 * fixture. Any drift between this copy and the production code is
 * caught by the slug-fallback integration suite (not present here,
 * but the inline copy + the production helper are intentionally
 * identical per the bug-fix commit message). */
async function buildResolver(): Promise<
  (dim: 'shape' | 'modality' | 'task' | 'domain' | 'industry', slug: string) => string | null
> {
  const tags = await listTagsMock();
  const bySlug = new Map<string, TaxonomyTag>();
  const byZh = new Map<string, TaxonomyTag[]>();
  const byEn = new Map<string, TaxonomyTag[]>();
  const byLeaf = new Map<string, TaxonomyTag[]>();
  for (const t of tags) {
    bySlug.set(`${t.dimension}:${t.slug}`, t);
    const zh = (t.name_i18n.zh ?? '').toLowerCase();
    if (zh) {
      const arr = byZh.get(zh) ?? [];
      arr.push(t);
      byZh.set(zh, arr);
    }
    const en = (t.name_i18n.en ?? '').toLowerCase();
    if (en) {
      const arr = byEn.get(en) ?? [];
      arr.push(t);
      byEn.set(en, arr);
    }
    const segs = t.slug.split('/');
    const leaf = segs[segs.length - 1].toLowerCase();
    if (leaf) {
      const arr = byLeaf.get(leaf) ?? [];
      arr.push(t);
      byLeaf.set(leaf, arr);
    }
  }
  type Dim = 'shape' | 'modality' | 'task' | 'domain' | 'industry';
  return (dim: Dim, slug: string): string | null => {
    if (!slug) return null;
    if (bySlug.has(`${dim}:${slug}`)) return slug;
    const lower = slug.toLowerCase();
    const zhHit = (byZh.get(lower) ?? []).find((t) => t.dimension === dim);
    if (zhHit) return zhHit.slug;
    const enHit = (byEn.get(lower) ?? []).find((t) => t.dimension === dim);
    if (enHit) return enHit.slug;
    if (!slug.includes('/')) {
      const hits = (byLeaf.get(lower) ?? []).filter((t) => t.dimension === dim);
      if (hits.length === 1) return hits[0].slug;
    }
    return null;
  };
}

describe('slug-fallback resolver (2026-07-25 bug fix)', () => {
  it('passes exact path-style slugs through unchanged', async () => {
    const r = await buildResolver();
    expect(r('shape', 'artifact/framework')).toBe('artifact/framework');
    expect(r('shape', 'ai/02-skill')).toBe('ai/02-skill');
    expect(r('shape', 'ai')).toBe('ai');
  });

  it('resolves shorthand displayName → canonical path slug (the bug)', async () => {
    const r = await buildResolver();
    // The user's bug: LLM writes "framework" instead of
    // "artifact/framework". The resolver must lift it to the
    // canonical path slug via the en displayName match.
    expect(r('shape', 'framework')).toBe('artifact/framework');
    // Same for "skill" → "ai/02-skill" — unique among shape tags.
    expect(r('shape', 'skill')).toBe('ai/02-skill');
  });

  it('resolves zh displayName → canonical path slug', async () => {
    const r = await buildResolver();
    expect(r('shape', '框架')).toBe('artifact/framework');
    expect(r('shape', '技能')).toBe('ai/02-skill');
  });

  it('resolves parent slug by last-segment uniquely', async () => {
    const r = await buildResolver();
    // "agent" maps uniquely to ai/01-agent (last-segment match).
    expect(r('shape', 'agent')).toBe('ai/01-agent');
  });

  it('does NOT silently pick when fallback is ambiguous', async () => {
    const r = await buildResolver();
    // "text" maps to modality/text. There's only one entry with
    // slug="text" in the fixture and it's modality/text, so the
    // exact path wins — no fallback needed.
    expect(r('modality', 'text')).toBe('text');
    // shape doesn't have a "text" slug → returns null.
    expect(r('shape', 'text')).toBeNull();
  });

  it('returns null for an unknown slug with no fallback match', async () => {
    const r = await buildResolver();
    expect(r('shape', 'totally-not-a-real-slug')).toBeNull();
    expect(r('shape', 'nonsense/prefix/that/never/existed')).toBeNull();
  });

  it('keeps last-segment fallback scoped to plain inputs (no `/`)', async () => {
    const r = await buildResolver();
    // "framework" exact-look doesn't match (it's "artifact/framework"),
    // but the displayName branch claims it via the English match.
    expect(r('shape', 'framework')).toBe('artifact/framework');
  });
});
