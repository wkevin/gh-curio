// @vitest-environment jsdom

import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { TagChip } from '@/components/tag-chip';
import type { ClientTag } from '@/lib/taxonomy-schema';

afterEach(cleanup);

/** Helper: pull the `<code>` element the chip uses for the slug. */
function slugText(dim: string, slug: string): string | null {
  const el = document.querySelector(`code[data-tag-chip-slug="${dim}:${slug}"]`);
  if (el) return el.textContent;
  // Fallback when no `data-tag-chip-slug` marker exists — pick the first
  // `<code>` inside the rendered chip container.
  const any = document.querySelector('code');
  return any?.textContent ?? null;
}

describe('TagChip (UC-13-01 — parent-path rendering)', () => {
  it('renders bare slug when no parent info is provided', () => {
    const { container } = render(<TagChip dimension="shape" slug="lib" />);
    // The chip's `<code>` segment contains the slug we render.
    expect(container.textContent).toContain('lib');
    expect(container.textContent).not.toContain('/lib');
  });

  it('prepends `parent/` when `tag.parent` is set (Tag-editor path)', () => {
    const tag = {
      slug: 'scene-text',
      dimension: 'task',
      parent: 'ocr',
      name_i18n: { zh: '场景文字识别' },
    };
    const { container } = render(
      <TagChip dimension="task" slug="scene-text" tag={tag as ClientTag} />,
    );
    expect(container.textContent).toContain('ocr/scene-text');
  });

  it('uses the explicit `parent` prop when `tag` is absent', () => {
    const { container } = render(
      <TagChip dimension="task" slug="scene-text" parent="ocr" />,
    );
    expect(container.textContent).toContain('ocr/scene-text');
  });

  it('looks up the parent via `parentMap` when neither `tag` nor `parent` is provided', () => {
    const { container } = render(
      <TagChip
        dimension="task"
        slug="scene-text"
        parentMap={{ 'task:scene-text': 'ocr', 'task:ocr': null }}
      />,
    );
    expect(container.textContent).toContain('ocr/scene-text');
  });

  it('falls back to bare slug when the parent map has no entry for this key', () => {
    const { container } = render(
      <TagChip dimension="task" slug="unknown" parentMap={{}} />,
    );
    expect(container.textContent).toContain('unknown');
    expect(container.textContent).not.toContain('/unknown');
  });

  it('parent=null (top-level tag) renders as bare slug (no trailing `/`)', () => {
    const { container } = render(
      <TagChip dimension="task" slug="ocr" parentMap={{ 'task:ocr': null }} />,
    );
    expect(container.textContent).toContain('ocr');
    // Make sure no `/ocr` (would mean we wrongly rendered `null/ocr`).
    expect(container.textContent).not.toContain('/ocr');
  });

  it('priority: tag.parent > explicit parent prop > parentMap lookup', () => {
    const tag = {
      slug: 'scene-text',
      dimension: 'task',
      parent: 'ocr',
      name_i18n: { zh: '场景文字识别' },
    };
    const { container } = render(
      <TagChip
        dimension="task"
        slug="scene-text"
        tag={tag as ClientTag}
        parent="should-not-win"
        parentMap={{ 'task:scene-text': 'also-should-not-win' }}
      />,
    );
    expect(container.textContent).toContain('ocr/scene-text');
    expect(container.textContent).not.toContain('should-not-win');
    expect(container.textContent).not.toContain('also-should-not-win');
  });
});
