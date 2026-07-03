// @vitest-environment jsdom

/**
 * Component tests for `TagDetailBody` (M6-T3).
 *
 * `TagDetailBody` is an async server component that fans out to three
 * server-side data sources:
 *   - `getTag`            (lib/taxonomy)      — tag metadata
 *   - `getTagNoteAction`  (server/actions/tags) — tag's note body
 *   - `listReposAction`   (server/actions/repos) — full repo list
 *
 * We mock all three so the body can render deterministically in a pure
 * jsdom environment. The contracts we cover:
 *
 *   - Hero: dim pill (dimension name), h1 = tag.name, code = tag.slug,
 *     optional description, the "{n} repo(s) use this tag" counter that
 *     reflects the FILTERED repo list (only repos whose `tags[dim]`
 *     contains this slug), singular vs. plural copy.
 *   - Tag note editor: initialValue comes from `getTagNoteAction`; if the
 *     note is null the editor receives an empty string.
 *   - Repos-using-this-tag section: empty state vs. list of `RepoCard`
 *     links. The filter is client-side (the body filters in-process);
 *     a tag should NOT include repos that don't carry it.
 *   - Sidebar `StatCard`s: metadata card (slug / dimension / parent /
 *     color swatch) and links card (back-to-/tags + GitHub search).
 *   - 404 path: `notFound()` is called when the tag doesn't exist
 *     (covers the "tag deleted out from under the URL" branch).
 *
 * `next/navigation`'s `notFound` is mocked because the import would
 * otherwise pull in the App Router runtime. We import the body AFTER
 * the mocks so the body sees the stubs.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { Tag } from '@/lib/taxonomy';
import type { RepoSummary } from '@/lib/repo-store';

// Mocks must be declared before the imports that consume them. Vitest
// hoists `vi.mock(...)` to the top of the file, but the factory body
// itself still runs at import time. `vi.hoisted` gives us a safe place
// to create the notFound stub (which has to THROW to mimic the real
// behaviour) because a regular `const` declared next to a `vi.mock`
// would be in the temporal dead zone when the factory executes.
const hoisted = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    // Real `notFound()` throws a special sentinel that Next catches. We
    // throw an ordinary Error so the test sees the abort without a
    // Next runtime in scope.
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('@/lib/taxonomy', () => ({
  getTag: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: hoisted.notFound,
  // `DeleteTagButton` is a client component and calls `useRouter()`.
  // The body test never exercises a delete click, but the router has
  // to resolve at module-init time or React throws.
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@/server/actions/tags', () => ({
  getTagNoteAction: vi.fn(),
  updateTagNoteAction: vi.fn(),
  deleteTagAction: vi.fn(),
}));
vi.mock('@/server/actions/repos', () => ({
  listReposAction: vi.fn(),
}));

import { getTag } from '@/lib/taxonomy';
import { getTagNoteAction } from '@/server/actions/tags';
import { listReposAction } from '@/server/actions/repos';
import { TagDetailBody } from '../tag-detail-body';

const getTagMock = vi.mocked(getTag);
const getTagNoteActionMock = vi.mocked(getTagNoteAction);
const listReposActionMock = vi.mocked(listReposAction);
const notFoundMock = hoisted.notFound;

function makeTag(overrides: Partial<Tag> = {}): Tag {
  return {
    slug: 'cli',
    dimension: 'shape',
    parent: null,
    name: 'Command-line interface',
    description: 'Tools that run in a terminal.',
    ...overrides,
  };
}

function makeRepo(overrides: Partial<RepoSummary> = {}): RepoSummary {
  return {
    slug: 'o/r',
    title: 'Some repo',
    description: '',
    stars: 0,
    language: 'TypeScript',
    tags: { shape: ['cli'], modality: [], task: [], 'domain-app': [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'medium',
    fetchedAt: '2024-01-01T00:00:00Z',
    createdAt: '2023-01-01T00:00:00Z',
    ...overrides,
  };
}

async function renderBody(
  params: { dim?: string; slug?: string } = {},
) {
  // `TagDetailBody` is an async server component. React 19 lets us
  // call it as a regular function that returns a promise; we await the
  // promise and then render the resulting tree. This is the pattern
  // documented for testing RSC components with @testing-library/react.
  const tree = await TagDetailBody({ dim: params.dim ?? 'shape', slug: params.slug ?? 'cli' });
  return render(tree as React.ReactElement);
}

describe('TagDetailBody (M6-T3)', () => {
  beforeEach(() => {
    // Default: a real tag, no note, no repos — every test overrides
    // what it needs. `mockReset` clears any prior implementation so
    // a test's `mockResolvedValue(...)` from the previous run doesn't
    // leak in.
    getTagMock.mockReset();
    getTagNoteActionMock.mockReset();
    listReposActionMock.mockReset();
    notFoundMock.mockReset();
    // Re-arm notFound's throw behaviour after the reset.
    notFoundMock.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND');
    });
    getTagMock.mockResolvedValue(makeTag());
    getTagNoteActionMock.mockResolvedValue(null);
    listReposActionMock.mockResolvedValue([]);
  });
  afterEach(() => {
    cleanup();
  });

  it('renders the hero: dim pill, name, slug, description, and a "0 repos" copy', async () => {
    await renderBody();

    // dim pill — the page uses the dimension id as a visible label.
    expect(document.body.textContent).toContain('shape');
    // tag name (h1) + slug (code).
    expect(document.body.textContent).toContain('Command-line interface');
    expect(document.body.textContent).toContain('cli');
    // description paragraph.
    expect(document.body.textContent).toContain('Tools that run in a terminal.');
    // 0 repos — plural "repos" (the ternary only picks singular for exactly 1).
    expect(document.body.textContent).toContain('0 repos use this tag');
  });

  it('shows "{n} repos use this tag" with plural copy when more than one repo matches', async () => {
    // Two repos carry `cli` in their `tags.shape` — the third doesn't,
    // so the filter must drop it.
    listReposActionMock.mockResolvedValue([
      makeRepo({ slug: 'o/a' }),
      makeRepo({ slug: 'o/b' }),
      makeRepo({ slug: 'o/c', tags: { shape: ['library'], modality: [], task: [], 'domain-app': [] } }),
    ]);

    await renderBody();

    expect(document.body.textContent).toContain('2 repos use this tag');
    // The unmatched repo's slug must NOT appear in the "Repos using
    // this tag" list.
    expect(document.body.textContent).not.toContain('o/c');
  });

  it('omits the description paragraph when the tag has no description', async () => {
    getTagMock.mockResolvedValue(makeTag({ description: undefined }));

    await renderBody();

    expect(document.body.textContent).toContain('Command-line interface');
    expect(document.body.textContent).not.toContain('Tools that run in a terminal.');
  });

  it('passes the loaded note body to <NoteEditor> as initialValue', async () => {
    getTagNoteActionMock.mockResolvedValue({ meta: makeTag(), body: 'my existing note' });

    await renderBody();

    // The NoteEditor renders its `initialValue` into a textarea labelled
    // "Markdown notes" — same label as the rest of the app. We only
    // need to assert the body lands on the DOM, not the full debounce
    // behaviour (covered separately in `note-editor.test.tsx`).
    const ta = document.querySelector(
      'textarea[aria-label="Markdown notes"]',
    ) as HTMLTextAreaElement | null;
    expect(ta).not.toBeNull();
    expect(ta!.value).toBe('my existing note');
  });

  it('passes an empty initialValue to <NoteEditor> when the note is null', async () => {
    getTagNoteActionMock.mockResolvedValue(null);

    await renderBody();

    const ta = document.querySelector(
      'textarea[aria-label="Markdown notes"]',
    ) as HTMLTextAreaElement | null;
    expect(ta).not.toBeNull();
    expect(ta!.value).toBe('');
  });

  it('renders the "Repos using this tag" empty state when no repos match', async () => {
    listReposActionMock.mockResolvedValue([]);

    await renderBody();

    expect(document.body.textContent).toContain('Repos using this tag');
    expect(document.body.textContent).toContain(
      'No repos are tagged with this yet.',
    );
  });

  it('renders a RepoCard link for each matching repo', async () => {
    listReposActionMock.mockResolvedValue([
      makeRepo({ slug: 'o/a', title: 'Alpha' }),
      makeRepo({ slug: 'o/b', title: 'Beta' }),
    ]);

    await renderBody();

    // RepoCard wraps the whole row in a `<Link href="/repos/...">` — the
    // list variant uses the repo slug as the link target.
    const links = Array.from(document.querySelectorAll('a[href^="/repos/"]'));
    const hrefs = links.map((a) => a.getAttribute('href')).sort();
    expect(hrefs).toEqual(['/repos/o/a', '/repos/o/b']);
    // Repo titles are visible inside each link.
    expect(document.body.textContent).toContain('Alpha');
    expect(document.body.textContent).toContain('Beta');
  });

  it('renders the sidebar "Tag metadata" StatCard with slug, dimension, parent, and color', async () => {
    getTagMock.mockResolvedValue(
      makeTag({
        slug: 'image-generation',
        dimension: 'task',
        parent: 'generation',
        name: 'Image Generation',
        description: 'Models that produce images.',
      }),
    );

    await renderBody();

    // StatCard titles.
    expect(document.body.textContent).toContain('Tag metadata');
    expect(document.body.textContent).toContain('Links');
    // Stat labels.
    expect(document.body.textContent).toContain('Slug');
    expect(document.body.textContent).toContain('Dimension');
    expect(document.body.textContent).toContain('Parent');
    expect(document.body.textContent).toContain('Color');
    // Slug value is shown in a <code>.
    expect(document.body.textContent).toContain('image-generation');
    // Parent is rendered as a navigable link to its detail page.
    // The body uses the URL dim ('shape', the default) for the href —
    // not the tag's `dimension` field, which is just a label.
    const parentLink = document.querySelector('a[href="/tags/shape/generation"]');
    expect(parentLink).not.toBeNull();
    expect(parentLink!.textContent).toContain('generation');
  });

  it('renders the parent stat as an em-dash when the tag has no parent', async () => {
    getTagMock.mockResolvedValue(makeTag({ parent: null }));

    await renderBody();

    // The em-dash is the visible "no parent" placeholder.
    expect(document.body.textContent).toContain('—');
    // No link to a parent detail page.
    expect(document.querySelector('a[href^="/tags/shape/"]')).toBeNull();
  });

  it('renders the "Search on GitHub" link with the slug encoded into the URL', async () => {
    getTagMock.mockResolvedValue(makeTag({ slug: 'image gen' }));

    await renderBody({ slug: 'image gen' });

    const gh = document.querySelector(
      'a[href^="https://github.com/search"]',
    ) as HTMLAnchorElement | null;
    expect(gh).not.toBeNull();
    // encodeURIComponent turns the space into %20.
    expect(gh!.href).toBe(
      'https://github.com/search?q=image%20gen&type=repositories',
    );
    // External link best-practice: target=_blank + rel=noopener.
    expect(gh!.getAttribute('target')).toBe('_blank');
    expect(gh!.getAttribute('rel')).toContain('noopener');
  });

  it('renders the "All tags" back link in the sidebar', async () => {
    await renderBody();

    const backLinks = Array.from(document.querySelectorAll('a[href="/tags"]'));
    // page shell also has a back link, so there are at least two.
    expect(backLinks.length).toBeGreaterThanOrEqual(1);
  });

  it('mount: tag with a description and 0 repos still shows the description (no early-out)', async () => {
    getTagMock.mockResolvedValue(
      makeTag({ description: 'Description should still render.' }),
    );
    listReposActionMock.mockResolvedValue([]);

    await renderBody();

    expect(document.body.textContent).toContain('Description should still render.');
    expect(document.body.textContent).toContain('0 repos use this tag');
    expect(document.body.textContent).toContain('No repos are tagged with this yet.');
  });

  it('notFound: aborts via notFound() when the tag does not exist', async () => {
    getTagMock.mockResolvedValue(undefined);

    await expect(renderBody()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('notFound: aborts via notFound() when the dimension is unknown', async () => {
    // We pass an unknown dim directly — `isDimension` is a real pure
    // function so the body will reject it without ever hitting the
    // mocks. The mock just has to be set up so the rejection path
    // doesn't accidentally resolve.
    await expect(TagDetailBody({ dim: 'bogus', slug: 'cli' })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });
});
