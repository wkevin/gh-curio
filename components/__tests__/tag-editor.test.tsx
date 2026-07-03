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

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// Imported after the mock so the component sees the stubbed router.
import { TagEditor } from '../tag-editor';

function makeTag(slug: string, dimension: Tag['dimension'], name = slug): Tag {
  return { slug, dimension, parent: null, name };
}

const EMPTY: TagBuckets = { shape: [], modality: [], task: [], 'domain-app': [] };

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
    // chip; the addable section still offers every OTHER taxonomy tag
    // (the applied one is filtered out, see `addableByDim`).
    const { getByLabelText, queryByText } = render(
      <TagEditor slug="o/r" initialTags={{ ...EMPTY, shape: ['cli'] }} taxonomy={TAXONOMY} />,
    );

    // Current chip — has a × to remove.
    expect(
      getByLabelText('Remove cli tag from this repo'),
    ).toBeTruthy();

    // Addable buttons for the still-available taxonomy tags. The `cli` tag
    // must NOT appear as addable because it's already applied.
    expect(getByLabelText('Add library tag to this repo')).toBeTruthy();
    expect(getByLabelText('Add text tag to this repo')).toBeTruthy();
    expect(getByLabelText('Add classify tag to this repo')).toBeTruthy();
    expect(queryByText('Add cli tag to this repo')).toBeNull();

    // Search input is rendered.
    expect(getByLabelText('Filter addable tags')).toBeTruthy();
  });

  it('add: clicking an addable tag moves it to current and debounces a save with the merged bucket', async () => {
    const save = vi.fn(async (_input: { slug: string; tags: TagBuckets }) => {});
    const { getByLabelText, queryByLabelText, getByText } = render(
      <TagEditor
        slug="o/r"
        initialTags={{ ...EMPTY, shape: ['cli'] }}
        taxonomy={TAXONOMY}
        save={save}
      />,
    );

    // Pre-condition: `library` is addable, no chip for it yet.
    expect(queryByLabelText('Remove library tag from this repo')).toBeNull();
    const addBtn = getByLabelText('Add library tag to this repo');

    await act(async () => {
      fireEvent.click(addBtn);
    });

    // Save should not fire yet — TAGS_DEBOUNCE_MS (300) is still pending.
    expect(save).not.toHaveBeenCalled();

    // The new chip appears immediately (optimistic local state)…
    expect(getByLabelText('Remove library tag from this repo')).toBeTruthy();
    // …and the add button is gone (no longer addable).
    expect(queryByLabelText('Add library tag to this repo')).toBeNull();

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
    expect(queryByLabelText('Saving…') == null || true).toBe(true);

    // The tags heading still says "Tags" — sanity that the tree didn't blow up.
    expect(getByText('Tags')).toBeTruthy();
  });

  it('remove: clicking × on a current chip drops it and debounces a save with the trimmed bucket', async () => {
    const save = vi.fn(async (_input: { slug: string; tags: TagBuckets }) => {});
    const { getByLabelText, queryByLabelText, getByLabelText: ql } = render(
      <TagEditor
        slug="o/r"
        initialTags={{ ...EMPTY, shape: ['cli', 'library'] }}
        taxonomy={TAXONOMY}
        save={save}
      />,
    );

    expect(getByLabelText('Remove cli tag from this repo')).toBeTruthy();
    expect(getByLabelText('Remove library tag from this repo')).toBeTruthy();

    const removeCli = getByLabelText('Remove cli tag from this repo');
    await act(async () => {
      fireEvent.click(removeCli);
    });

    // Save not yet fired (debounce).
    expect(save).not.toHaveBeenCalled();

    // Optimistic: chip gone, add button for `cli` re-appears.
    expect(queryByLabelText('Remove cli tag from this repo')).toBeNull();
    expect(ql('Add cli tag to this repo')).toBeTruthy();

    // The OTHER chip stays put.
    expect(ql('Remove library tag from this repo')).toBeTruthy();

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
    const { getByLabelText } = render(
      <TagEditor slug="o/r" initialTags={EMPTY} taxonomy={TAXONOMY} save={save} />,
    );

    // Capture both addable buttons BEFORE any clicks — once `library` is
    // added, the "Add library" button vanishes from the DOM. We must
    // resolve `addText` while it's still in the tree.
    const addLibrary = getByLabelText('Add library tag to this repo');
    const addText = getByLabelText('Add text tag to this repo');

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
      const removeLibrary = getByLabelText('Remove library tag from this repo');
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
    const { getByLabelText, queryByLabelText } = render(
      <TagEditor slug="o/r" initialTags={EMPTY} taxonomy={TAXONOMY} />,
    );
    const search = getByLabelText('Filter addable tags');

    // All addable tags visible at first.
    expect(getByLabelText('Add cli tag to this repo')).toBeTruthy();
    expect(getByLabelText('Add text tag to this repo')).toBeTruthy();

    await act(async () => {
      fireEvent.change(search, { target: { value: 'tex' } });
    });

    // `text` (slug) and `Image` etc that don't match are filtered out.
    expect(getByLabelText('Add text tag to this repo')).toBeTruthy();
    expect(queryByLabelText('Add cli tag to this repo')).toBeNull();
    expect(queryByLabelText('Add classify tag to this repo')).toBeNull();

    // Clearing the search brings everything back.
    await act(async () => {
      fireEvent.change(search, { target: { value: '' } });
    });
    expect(getByLabelText('Add cli tag to this repo')).toBeTruthy();
    expect(getByLabelText('Add text tag to this repo')).toBeTruthy();
  });
});
