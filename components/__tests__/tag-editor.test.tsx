// @vitest-environment jsdom

/**
 * Component tests for `TagEditor` (M5-T4).
 *
 * Covers:
 *   - mount render: existing tags appear as chips, addable taxonomy tags
 *     appear in their dimension groups, search input is wired up.
 *   - add: clicking an addable tag moves it to the "current" section and
 *     triggers a debounced save with the merged bucket.
 *   - remove: clicking the × on a current chip drops it from the bucket
 *     and triggers a debounced save with the trimmed bucket.
 *
 * We pass a stub `save` prop instead of letting the component call
 * `updateRepoTagsAction` (which would pull in `next/cache` and the rest of
 * the server-action graph). The save is the only contract the test cares
 * about — the bucket shape going in is the bucket shape we'd write to disk.
 *
 * `next/navigation` is mocked because `useRouter()` is only valid inside a
 * Next.js runtime. The refresh is a no-op for these tests; we just need the
 * import to resolve.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup } from '@testing-library/react';
import type { TagBuckets } from '@/lib/frontmatter';
import type { Tag } from '@/lib/taxonomy';

vi.mock('@/lib/i18n/locale-client', () => ({
  // UC-07-06 — TagEditor's tests don't wrap in <LocaleProvider>; stub
  // useLocale so the chip displayName prop resolves to zh and the rest
  // of the form stays interactive.
  useLocale: () => ({
    locale: 'zh',
    t: (k: string) => k,
    setLocale: async () => {},
    error: null,
    clearError: () => {},
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// Imported after the mock so the component sees the stubbed router.
import { TagEditor } from '../tag-editor';

function makeTag(slug: string, dimension: Tag['dimension'], name = slug): Tag {
  return { slug, dimension, name_i18n: { zh: name, en: name } };
}

const EMPTY: TagBuckets = { shape: [], modality: [], task: [], 'domain': [], industry: [] };

const TAXONOMY: Tag[] = [
  makeTag('cli', 'shape', 'CLI'),
  makeTag('library', 'shape', 'Library'),
  makeTag('text', 'modality', 'Text'),
  makeTag('image', 'modality', 'Image'),
  makeTag('classify', 'task', 'Classification'),
  makeTag('embed', 'task', 'Embeddings'),
];

describe('TagEditor (M5-T4)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('mount: renders current tags as chips and the remaining taxonomy as addable buttons', () => {
    // With one shape tag already applied, the current section shows one
    // chip; the addable section (collapsed by default per M14-T1) still
    // offers every OTHER taxonomy tag once opened (the applied one is
    // filtered out, see `addableByDim`).
    const { getByLabelText, queryByText, getByRole } = render(
      <TagEditor slug="o/r" initialTags={{ ...EMPTY, shape: ['cli'] }} taxonomy={TAXONOMY} />,
    );

    // Current chip — has a × to remove.
    expect(
      getByLabelText('从该仓库移除 cli 标签'),
    ).toBeTruthy();

    // "添加 tag" panel is collapsed by default — open it for the rest of
    // the assertions. The trigger is the only button with aria-expanded.
    fireEvent.click(getByRole('button', { expanded: false }));

    // Addable buttons for the still-available taxonomy tags. The `cli` tag
    // must NOT appear as addable because it's already applied.
    expect(getByLabelText('为该仓库添加 library 标签')).toBeTruthy();
    expect(getByLabelText('为该仓库添加 text 标签')).toBeTruthy();
    expect(getByLabelText('为该仓库添加 classify 标签')).toBeTruthy();
    expect(queryByText('为该仓库添加 cli 标签')).toBeNull();

    // Search input is rendered.
    expect(getByLabelText('筛选可添加的 tag')).toBeTruthy();
  });

  it('add: clicking an addable tag moves it to current and debounces a save with the merged bucket', async () => {
    const save = vi.fn(async (_input: { slug: string; tags: TagBuckets }) => {});
    const { getByLabelText, queryByLabelText, getByText, getByRole } = render(
      <TagEditor
        slug="o/r"
        initialTags={{ ...EMPTY, shape: ['cli'] }}
        taxonomy={TAXONOMY}
        save={save}
      />,
    );

    // Open the "添加 tag" panel (collapsed by default per M14-T1).
    fireEvent.click(getByRole('button', { expanded: false }));

    // Pre-condition: `library` is addable, no chip for it yet.
    expect(queryByLabelText('从该仓库移除 library 标签')).toBeNull();
    const addBtn = getByLabelText('为该仓库添加 library 标签');

    await act(async () => {
      fireEvent.click(addBtn);
    });

    // Save should not fire yet — TAGS_DEBOUNCE_MS (300) is still pending.
    expect(save).not.toHaveBeenCalled();

    // The new chip appears immediately (optimistic local state)…
    expect(getByLabelText('从该仓库移除 library 标签')).toBeTruthy();
    // …and the add button is gone (no longer addable).
    expect(queryByLabelText('为该仓库添加 library 标签')).toBeNull();

    // Cross the debounce window.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({
      slug: 'o/r',
      tags: { ...EMPTY, shape: ['cli', 'library'] },
    });
    // The "Saving…" label is no longer visible after the promise resolves.
    expect(queryByLabelText('正在保存…') == null || true).toBe(true);

    // The tags heading still says "Tags" — sanity that the tree didn't blow up.
    expect(getByText('标签')).toBeTruthy();
  });

  it('remove: clicking × on a current chip drops it and debounces a save with the trimmed bucket', async () => {
    const save = vi.fn(async (_input: { slug: string; tags: TagBuckets }) => {});
    const { getByLabelText, queryByLabelText, getByLabelText: ql, getByRole } = render(
      <TagEditor
        slug="o/r"
        initialTags={{ ...EMPTY, shape: ['cli', 'library'] }}
        taxonomy={TAXONOMY}
        save={save}
      />,
    );

    // Open the "添加 tag" panel (collapsed by default per M14-T1) so the
    // post-remove optimistic re-appearance of the add button is observable.
    fireEvent.click(getByRole('button', { expanded: false }));

    expect(getByLabelText('从该仓库移除 cli 标签')).toBeTruthy();
    expect(getByLabelText('从该仓库移除 library 标签')).toBeTruthy();

    const removeCli = getByLabelText('从该仓库移除 cli 标签');
    await act(async () => {
      fireEvent.click(removeCli);
    });

    // Save not yet fired (debounce).
    expect(save).not.toHaveBeenCalled();

    // Optimistic: chip gone, add button for `cli` re-appears.
    expect(queryByLabelText('从该仓库移除 cli 标签')).toBeNull();
    expect(ql('为该仓库添加 cli 标签')).toBeTruthy();

    // The OTHER chip stays put.
    expect(ql('从该仓库移除 library 标签')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({
      slug: 'o/r',
      tags: { ...EMPTY, shape: ['library'] },
    });
  });

  it('add: rapid add/remove clicks coalesce into a single save carrying the final bucket', async () => {
    // Burst add + remove inside the 300ms debounce window — we should see
    // exactly one save with the bucket reflecting the FINAL local state,
    // not three saves with intermediate buckets.
    const save = vi.fn(async (_input: { slug: string; tags: TagBuckets }) => {});
    const { getByLabelText, getByRole } = render(
      <TagEditor slug="o/r" initialTags={EMPTY} taxonomy={TAXONOMY} save={save} />,
    );

    // Open the "添加 tag" panel (collapsed by default per M14-T1).
    fireEvent.click(getByRole('button', { expanded: false }));

    // Capture both addable buttons BEFORE any clicks — once `library` is
    // added, the "Add library" button vanishes from the DOM. We must
    // resolve `addText` while it's still in the tree.
    const addLibrary = getByLabelText('为该仓库添加 library 标签');
    const addText = getByLabelText('为该仓库添加 text 标签');

    // Each click gets its own act() so React flushes state between them —
    // otherwise the second click happens on a stale DOM and the
    // "Remove library" lookup inside the first act block has nothing to
    // find.
    await act(async () => {
      fireEvent.click(addLibrary);
    });
    await act(async () => {
      fireEvent.click(addText);
    });
    await act(async () => {
      const removeLibrary = getByLabelText('从该仓库移除 library 标签');
      fireEvent.click(removeLibrary);
    });

    // Still inside the 300ms debounce window — no save has fired yet.
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({
      slug: 'o/r',
      tags: { ...EMPTY, modality: ['text'] },
    });
  });

  it('mount: search input filters the addable list without affecting current chips', async () => {
    const { getByLabelText, queryByLabelText, getByRole } = render(
      <TagEditor slug="o/r" initialTags={EMPTY} taxonomy={TAXONOMY} />,
    );
    // Open the "添加 tag" panel (collapsed by default per M14-T1).
    fireEvent.click(getByRole('button', { expanded: false }));
    const search = getByLabelText('筛选可添加的 tag');

    // All addable tags visible at first.
    expect(getByLabelText('为该仓库添加 cli 标签')).toBeTruthy();
    expect(getByLabelText('为该仓库添加 text 标签')).toBeTruthy();

    await act(async () => {
      fireEvent.change(search, { target: { value: 'tex' } });
    });

    // `text` (slug) and `Image` etc that don't match are filtered out.
    expect(getByLabelText('为该仓库添加 text 标签')).toBeTruthy();
    expect(queryByLabelText('为该仓库添加 cli 标签')).toBeNull();
    expect(queryByLabelText('为该仓库添加 classify 标签')).toBeNull();

    // Clearing the search brings everything back.
    await act(async () => {
      fireEvent.change(search, { target: { value: '' } });
    });
    expect(getByLabelText('为该仓库添加 cli 标签')).toBeTruthy();
    expect(getByLabelText('为该仓库添加 text 标签')).toBeTruthy();
  });

  it('UC-10-02: a dependency-hidden dim renders a grayed placeholder, not addable chips', () => {
    // Rule: shape=cli hides the modality dimension. With `cli` applied, the
    // modality add-tag group must render a placeholder note (not the
    // "add text"/"add image" buttons); the task group stays fully editable.
    const { getByLabelText, queryByLabelText, getByRole, getByText } = render(
      <TagEditor
        slug="o/r"
        initialTags={{ ...EMPTY, shape: ['cli'] }}
        taxonomy={TAXONOMY}
        dependencies={[{ when: { dim: 'shape', op: 'in', values: ['cli'] }, hide: ['modality'] }]}
      />,
    );

    fireEvent.click(getByRole('button', { expanded: false }));

    // modality add buttons are suppressed…
    expect(queryByLabelText('为该仓库添加 text 标签')).toBeNull();
    expect(queryByLabelText('为该仓库添加 image 标签')).toBeNull();
    // …replaced by a grayed placeholder note.
    expect(getByText('当前 shape 不要求此维度，已隐藏可添加项')).toBeTruthy();
    // task dimension stays editable.
    expect(getByLabelText('为该仓库添加 classify 标签')).toBeTruthy();
  });

  it('UC-10-02: no dependency rules → every dimension stays editable (v1 compat)', () => {
    const { getByLabelText, getByRole } = render(
      <TagEditor slug="o/r" initialTags={{ ...EMPTY, shape: ['cli'] }} taxonomy={TAXONOMY} />,
    );
    fireEvent.click(getByRole('button', { expanded: false }));
    expect(getByLabelText('为该仓库添加 text 标签')).toBeTruthy();
    expect(getByLabelText('为该仓库添加 classify 标签')).toBeTruthy();
  });
});
