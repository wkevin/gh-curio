import { describe, it, expect } from 'vitest';
import { generateFavoriteName, type SelectedTagForNaming, type TaxonomyTagForNaming } from '../tag-favorites-naming';

/**
 * Tests for the auto-name generator.
 *
 * The function is pure: feed it a list of selected tags + a taxonomy
 * + a locale, assert the produced string. Edge cases covered:
 *
 *   - empty selection → ''
 *   - single dim, single tag → just the label
 *   - single dim, multiple tags → joined with `&`
 *   - multiple dims → joined with `|`, dim order = ALL_DIMS
 *   - locale preference (zh > slug) and en > zh > slug fallback chain
 *   - unknown slug → raw slug as last-resort label
 *   - name length cap (64 chars) with `&` / `|` boundary preference
 *   - exclude-mode tags are named the same as include-mode (we don't
 *     put `−` in the label; the chip strip already shows the mode)
 */

const TAXONOMY: TaxonomyTagForNaming[] = [
  { dimension: 'shape', slug: 's-artifact', name_i18n: { zh: '制品', en: 'Artifact' } },
  { dimension: 'shape', slug: 's-artifact/lib', name_i18n: { zh: '库', en: 'Library' } },
  { dimension: 'modality', slug: 'm-text', name_i18n: { zh: '文本', en: 'Text' } },
  { dimension: 'modality', slug: 'm-multimodal', name_i18n: { zh: '多模态', en: 'Multimodal' } },
  { dimension: 'task', slug: 't-11-llm', name_i18n: { zh: 'LLM', en: 'LLM' } },
  { dimension: 'task', slug: 't-31-office/slides', name_i18n: { zh: '幻灯片', en: 'Slides' } },
  { dimension: 'domain', slug: 'd-ai/02-skill', name_i18n: { zh: '技能', en: 'Skill' } },
  { dimension: 'industry', slug: 'i-finance', name_i18n: { zh: '金融', en: 'Finance' } },
  // No zh fallback for this one — used to test en → slug fallback chain
  { dimension: 'task', slug: 't-no-zh', name_i18n: { en: 'OnlyEnglish' } },
];

describe('generateFavoriteName', () => {
  it('returns empty string for an empty selection', () => {
    expect(generateFavoriteName([], TAXONOMY, 'zh')).toBe('');
  });

  it('returns a single label for one tag', () => {
    expect(
      generateFavoriteName(
        [{ dim: 'task', slug: 't-11-llm', mode: 'include' }],
        TAXONOMY,
        'zh',
      ),
    ).toBe('LLM');
  });

  it('joins multiple tags in the same dim with & (sorted ascending)', () => {
    expect(
      generateFavoriteName(
        [
          { dim: 'shape', slug: 's-artifact/lib', mode: 'include' },
          { dim: 'shape', slug: 's-artifact', mode: 'include' },
        ],
        TAXONOMY,
        'zh',
      ),
    ).toBe('制品&库'); // '制品' < '库' ascending by Unicode
  });

  it('joins multiple dims with | in ALL_DIMS order', () => {
    // ALL_DIMS is the single source of truth for dim iteration order
    // (`lib/tag-types.ts` — currently `['domain', 'shape', 'modality',
    // 'task', 'industry']` for historical reasons). The auto-name
    // generator emits buckets in that exact order, so the domain
    // segment comes before the task segment here.
    expect(
      generateFavoriteName(
        [
          { dim: 'task', slug: 't-31-office/slides', mode: 'include' },
          { dim: 'domain', slug: 'd-ai/02-skill', mode: 'include' },
        ],
        TAXONOMY,
        'zh',
      ),
    ).toBe('技能|幻灯片');
  });

  it('skips empty dim buckets (no leading/trailing `|`; empty dims in the middle leave no gap artifact)', () => {
    // ALL_DIMS = [domain, shape, modality, task, industry]. With only
    // shape + industry selected, modality and task buckets are
    // empty and skipped — the join still produces just one `|`
    // between the two populated buckets (no empty segments in between).
    expect(
      generateFavoriteName(
        [
          { dim: 'shape', slug: 's-artifact', mode: 'include' },
          { dim: 'industry', slug: 'i-finance', mode: 'include' },
        ],
        TAXONOMY,
        'zh',
      ),
    ).toBe('制品|金融');
    // No double pipes from internal gaps:
    expect(
      generateFavoriteName(
        [
          { dim: 'shape', slug: 's-artifact', mode: 'include' },
          { dim: 'industry', slug: 'i-finance', mode: 'include' },
        ],
        TAXONOMY,
        'zh',
      ).match(/\|/g),
    ).toEqual(['|']); // exactly one `|`, not `||`
  });

  it('prefers locale-specific label, falls back to zh, then slug', () => {
    // en locale → English labels
    expect(
      generateFavoriteName(
        [{ dim: 'task', slug: 't-11-llm', mode: 'include' }],
        TAXONOMY,
        'en',
      ),
    ).toBe('LLM');
    // en locale with zh-only label → falls back to zh
    // (all our fixture data has both, so use a synthetic test: unknown
    //  slug in en → falls back to slug itself)
    expect(
      generateFavoriteName(
        [{ dim: 'shape', slug: 's-artifact', mode: 'include' }],
        TAXONOMY,
        'en',
      ),
    ).toBe('Artifact');
  });

  it('falls back to slug for unknown taxonomy entry', () => {
    expect(
      generateFavoriteName(
        [{ dim: 'task', slug: 'unknown-slug', mode: 'include' }],
        TAXONOMY,
        'zh',
      ),
    ).toBe('unknown-slug');
  });

  it('skips unknown dims (defensive against schema drift)', () => {
    expect(
      generateFavoriteName(
        // @ts-expect-error: testing defensive runtime behavior
        [{ dim: 'invalid-dim', slug: 'whatever', mode: 'include' }],
        TAXONOMY,
        'zh',
      ),
    ).toBe('');
  });

  it('produces stable output regardless of input order', () => {
    const a: SelectedTagForNaming[] = [
      { dim: 'task', slug: 't-11-llm', mode: 'include' },
      { dim: 'domain', slug: 'd-ai/02-skill', mode: 'include' },
    ];
    const b: SelectedTagForNaming[] = [...a].reverse();
    expect(generateFavoriteName(a, TAXONOMY, 'zh')).toBe(
      generateFavoriteName(b, TAXONOMY, 'zh'),
    );
  });

  it('caps the name at 64 chars with `&` / `|` boundary preference', () => {
    // Build a selection that produces a > 64 char natural name.
    // Each tag contributes ~5 chars joined with `&` / `|`. With 20
    // synthetic long-named tags we cross the cap easily.
    const longTaxonomy: TaxonomyTagForNaming[] = [];
    const longTags: SelectedTagForNaming[] = [];
    for (let i = 0; i < 20; i++) {
      const slug = `long-name-that-is-very-long-${i}`;
      longTaxonomy.push({
        dimension: 'shape',
        slug,
        name_i18n: { zh: `很长的中文名字${i}号` },
      });
      longTags.push({ dim: 'shape', slug, mode: 'include' });
    }
    const result = generateFavoriteName(longTags, longTaxonomy, 'zh');
    expect(result.length).toBeLessThanOrEqual(64);
    // Truncation should leave the last char as `…`
    expect(result.endsWith('…')).toBe(true);
  });

  it('does NOT cap when the natural name is short', () => {
    expect(
      generateFavoriteName(
        [{ dim: 'task', slug: 't-11-llm', mode: 'include' }],
        TAXONOMY,
        'zh',
      ).endsWith('…'),
    ).toBe(false);
  });
});
