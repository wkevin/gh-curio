// @vitest-environment jsdom

import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { TagChip } from '@/components/tag-chip';
import type { ClientTag } from '@/lib/taxonomy-schema';
import type { Tag as Taxonomy } from '@/lib/taxonomy-schema';

afterEach(cleanup);

/** Build a `tagMap` keyed by `${dim}:${slug}` carrying the fields each
 *  TagChip needs to render its displayName path. */
function tagMap(entries: Taxonomy[]): Record<string, Pick<Taxonomy, 'slug' | 'name_i18n' | 'parent'>> {
  const out: Record<string, Pick<Taxonomy, 'slug' | 'name_i18n' | 'parent'>> = {};
  for (const t of entries) {
    out[`${t.dimension}:${t.slug}`] = {
      slug: t.slug,
      name_i18n: t.name_i18n,
      parent: t.parent,
    };
  }
  return out;
}

/** Convenience fixtures. */
const ocr: Taxonomy = {
  slug: 'ocr',
  dimension: 'task',
  parent: null,
  name_i18n: { zh: 'OCR', en: 'OCR' },
};
const sceneText: Taxonomy = {
  slug: 'scene-text',
  dimension: 'task',
  parent: 'ocr',
  name_i18n: { zh: '场景文字识别', en: 'Scene text recognition' },
};
const lib: Taxonomy = {
  slug: 'lib',
  dimension: 'shape',
  parent: null,
  name_i18n: { zh: '库', en: 'Library' },
};

/**
 * UC-13-01 — chip displayName-path display rules (zh-locale default):
 *
 * - The chip's PARENT prefix is the parent's DISPLAY NAME (`OCR`), not the
 *   parent slug (`ocr`). The 2026-07-16 user-driven re-scope decided the
 *   slug-only path reads poorly on a zh list / detail page that is
 *   already displayName-first everywhere else.
 *
 * - Resolution priority for the parent:
 *   1. `tag.parent` (full Tag object passed via the `tag` prop)
 *   2. explicit `parent` prop
 *   3. `tagMap[childKey].parent` (server-built in `app/page.tsx`)
 *
 *   The parent's displayName is then resolved from `tagMap[parentKey]`
 *   falling back to its slug.
 *
 * - Both showSlug=true (filter bar / list) AND showSlug=false (TagEditor
 *   current-tags row) render the same displayName-path text. The visible
 *   `<code>` is decorative; the **slug path** is preserved via the chip's
 *   `aria-label` for screen readers and copy-paste.
 */
describe('TagChip (UC-13-01 — displayName parent path)', () => {
  it('renders bare child displayName when no parent info is provided', () => {
    const { container } = render(<TagChip dimension="shape" slug="lib" tagMap={tagMap([lib])} />);
    // showSlug=true → `<code>库</code>` — displayName, not the slug.
    expect(container.textContent).toContain('库');
    expect(container.textContent).not.toContain('lib');
  });

  it('shows displayName path when parent metadata is in tagMap', () => {
    const { container } = render(
      <TagChip
        dimension="task"
        slug="scene-text"
        tagMap={tagMap([ocr, sceneText])}
      />,
    );
    expect(container.textContent).toContain('OCR/场景文字识别');
    expect(container.textContent).not.toContain('ocr/scene-text');
    expect(container.textContent).not.toContain('lib');
  });

  it('showSlug=false renders the same displayName path (TagEditor mode)', () => {
    const { container } = render(
      <TagChip
        dimension="task"
        slug="scene-text"
        tagMap={tagMap([ocr, sceneText])}
        showSlug={false}
        tag={sceneText as ClientTag}
      />,
    );
    expect(container.textContent).toContain('OCR/场景文字识别');
  });

  it('falls back to bare child when parent path is unknown (orphan slug)', () => {
    const { container } = render(
      <TagChip dimension="task" slug="nonexistent" tagMap={tagMap([ocr])} />,
    );
    // showDim=true (default) prepends `task:`; showSlug=true has no entry
    // to lookup, so the chip shows the slug itself with no parent prefix.
    expect(container.textContent).toContain('nonexistent');
    expect(container.textContent).not.toMatch(/[A-Za-z]+\/nonexistent/);
  });

  it('falls back to parent SLUG when the parent is not in tagMap', () => {
    // No entry for `ocr` in tagMap → parent prefix is the slug `ocr`.
    const { container } = render(
      <TagChip
        dimension="task"
        slug="scene-text"
        tagMap={tagMap([sceneText])}
      />,
    );
    expect(container.textContent).toContain('ocr/场景文字识别');
  });

  it('uses the `tag` prop directly when provided (TagEditor / filter bar)', () => {
    const { container } = render(
      <TagChip
        dimension="task"
        slug="scene-text"
        tag={sceneText as ClientTag}
        tagMap={tagMap([ocr])}
      />,
    );
    expect(container.textContent).toContain('OCR/场景文字识别');
  });

  it('priority: tag.parent > explicit parent prop > tagMap lookup', () => {
    const wrongTag = { ...sceneText, parent: 'should-not-win' } as ClientTag;
    const { container } = render(
      <TagChip
        dimension="task"
        slug="scene-text"
        tag={wrongTag}
        parent="also-should-not-win"
        tagMap={tagMap([ocr, sceneText])}
      />,
    );
    // tag.parent = 'should-not-win' is the parent's slug, so when the
    // tag wins, the chip looks up `should-not-win` in tagMap, doesn't
    // find it, and falls back to the slug as the parent label.
    // The point: tag.parent wins; tagMap value for `task:scene-text`
    // (which has parent=ocr) is ignored.
    expect(container.textContent).toContain('should-not-win/场景文字识别');
  });
});
