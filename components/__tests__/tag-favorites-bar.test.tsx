// @vitest-environment jsdom

/**
 * Tests for `<TagFavoritesBar>` — the horizontal chip strip rendered
 * above the repo table on the home page.
 *
 * The bar is the quick-access surface for saved tag filters (a.k.a.
 * "tag favorites"). It does NOT host per-row tag editing or
 * export/import — those moved to the settings page. What it DOES:
 *
 *   - Render a list of favorites as compact chips (★ prefix on the
 *     active one, "共享" badge on admin-sourced ones)
 *   - Show a contextual `+ 收藏当前筛选` button when the user has a
 *     live tag selection AND no active favorite
 *   - Open an inline create form on click (auto-name pre-filled,
 *     Enter saves, Esc cancels)
 *   - Click chip → apply (push `?fav=<id>`)
 *   - Double-click chip name → inline rename (Enter / Esc)
 *   - × on chip → delete (with confirm)
 *   - Stale indicator on the active chip when the URL has drifted
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, screen } from '@testing-library/react';

let spTemplate = '';
const pushMock = vi.fn();
const refreshMock = vi.fn();
const addTagFavoriteAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const deleteTagFavoriteAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const renameTagFavoriteAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const confirmMock = vi.fn(() => true);
const alertMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
  useSearchParams: () => new URLSearchParams(spTemplate),
}));

vi.mock('@/lib/i18n/locale-client', () => ({
  useLocale: () => ({
    locale: 'zh',
    t: (k: string) => k,
    setLocale: async () => {},
    error: null,
    clearError: () => {},
  }),
}));

vi.mock('@/server/actions/tag-favorites', () => ({
  addTagFavoriteAction: (input: unknown) => addTagFavoriteAction(input as never),
  deleteTagFavoriteAction: (input: unknown) => deleteTagFavoriteAction(input as never),
  renameTagFavoriteAction: (input: unknown) => renameTagFavoriteAction(input as never),
}));

import { TagFavoritesBar } from '../tag-favorites-bar';
import { LOCAL_TAG_FAVORITES_KEY } from '@/lib/local-tag-favorites';
import type { TagFavorite } from '@/lib/tag-favorites-schema';

const TAXONOMY = [
  { dimension: 'shape' as const, slug: 's-artifact', name_i18n: { zh: '制品' } },
  { dimension: 'task' as const, slug: 't-11-llm', name_i18n: { zh: 'LLM' } },
  { dimension: 'domain' as const, slug: 'd-ai/02-skill', name_i18n: { zh: '技能' } },
];

function makeFavorite(
  id: string,
  name: string,
  overrides: Partial<TagFavorite> = {},
): TagFavorite {
  return {
    id,
    name,
    tags: [],
    view: 'card',
    sort: { by: 'stars', order: 'desc' },
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  spTemplate = '';
  window.localStorage.clear();
  window.confirm = confirmMock;
  window.alert = alertMock;
});
afterEach(() => cleanup());

/* ────────────────────────────────────────────────────────────────────── */
/*  Rendering                                                              */
/* ────────────────────────────────────────────────────────────────────── */

describe('rendering', () => {
  it('renders the chip strip header', () => {
    spTemplate = '';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.getByText('tagFavorites.bar.label')).toBeTruthy();
  });

  it('renders empty state when there are no favorites', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.getByText('tagFavorites.empty')).toBeTruthy();
  });

  it('renders a chip per favorite with name', () => {
    spTemplate = '';
    render(
      <TagFavoritesBar
        serverFavorites={[
          makeFavorite('a', '我的视图'),
          makeFavorite('b', '工作集'),
        ]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.getByText('我的视图')).toBeTruthy();
    expect(screen.getByText('工作集')).toBeTruthy();
  });

  it('active favorite appears in the hero card, NOT in the chip list', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[
          makeFavorite('a', 'A'),
          makeFavorite('b', 'B-active'),
          makeFavorite('c', 'C'),
        ]}
        activeId="b"
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    // The active favorite lives in the hero card (title is
    // `tagFavorites.rename.aria`, not the chip's `应用 X`).
    expect(screen.getByTitle('tagFavorites.rename.aria').textContent).toBe('B-active');
    // The chip list at the bottom shows only the OTHER two — never the
    // active one (no visual duplicate).
    const chipButtons = screen.getAllByTitle(/^应用 /);
    const chipNames = chipButtons.map((b) => b.textContent);
    expect(chipNames).toContain('A');
    expect(chipNames).toContain('C');
    expect(chipNames).not.toContain('B-active');
    // The list header also flips to "其他收藏" when an active is
    // filtering the rest out.
    expect(screen.getByText('其他收藏')).toBeTruthy();
  });

  it('without an active favorite, list shows all and header is the default label', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[
          makeFavorite('a', 'A'),
          makeFavorite('b', 'B'),
        ]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    // Both chips visible in the list, no hero card.
    expect(screen.queryByText('其他收藏')).toBeNull();
    expect(screen.getByText('tagFavorites.bar.label')).toBeTruthy();
    const chipButtons = screen.getAllByTitle(/^应用 /);
    expect(chipButtons.map((b) => b.textContent).sort()).toEqual(['A', 'B']);
  });

  it('shows the 共享 badge for admin-sourced favorites', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'shared-one')]}
        activeId={null}
        isAdmin
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.getByText('tagFavorites.badge.admin')).toBeTruthy();
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  + 收藏当前筛选 button visibility                                       */
/* ────────────────────────────────────────────────────────────────────── */

describe('+ 收藏当前筛选 button', () => {
  it('is hidden when no tag is in the URL', () => {
    spTemplate = '';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.queryByText('收藏当前筛选')).toBeNull();
  });

  it('is visible when there are URL tags and no active favorite', () => {
    spTemplate = '?tag=%2Btask%3At-11-llm';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.getByText('收藏当前筛选')).toBeTruthy();
  });

  it('is hidden when an active favorite is already selected', () => {
    spTemplate = '?tag=%2Btask%3At-11-llm';
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'A', { tags: [{ dim: 'task', slug: 't-11-llm', mode: 'include' }] })]}
        activeId="a"
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.queryByText('收藏当前筛选')).toBeNull();
  });

  it('parses the canonical `:` separator (UC-02-01)', () => {
    spTemplate = '?tag=%2Btask%3At-11-llm';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.getByText('收藏当前筛选')).toBeTruthy();
  });

  it('falls back to the legacy `/` separator for old URLs', () => {
    spTemplate = '?tag=%2Btask%2Ft-11-llm';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    // Backward compat: pre-UC-02-01 URLs with `/` still trigger the
    // + button (so old bookmarks continue to work).
    expect(screen.getByText('收藏当前筛选')).toBeTruthy();
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Active filter chips (with × to remove individual tags)                  */
/*  — moved from <TagFilterBar> to the TOP of this bar (2026-08-05).        */
/* ────────────────────────────────────────────────────────────────────── */

describe('Active filter chips section', () => {
  it('renders at the top of the bar (below hero card) when hasSelection', () => {
    spTemplate = '?tag=%2Btask%3At-11-llm';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    // "Active:" label is present (CSS uppercases it to ACTIVE:).
    expect(screen.getByText('Active:')).toBeTruthy();
    // The current tag is rendered as a chip in this section.
    // TagChip displays the localized displayName (zh: "LLM" for
    // slug "t-11-llm"), not the raw slug.
    const section = screen.getByText('Active:').parentElement!;
    expect(section.textContent).toContain('LLM');
  });

  it('does NOT render when no tag is in the URL', () => {
    spTemplate = '';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.queryByText('Active:')).toBeNull();
  });

  it('removes a single tag from the URL when its × is clicked', () => {
    spTemplate = '?tag=%2Btask%3At-11-llm&tag=%2Bdomain%3Ad-ai%2F02-skill';
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    // Click the × on the t-11-llm chip — TagChip renders the ×
    // button with aria-label="移除 task/t-11-llm" (or similar). Find
    // the chip's remove button and click it.
    const removeButtons = screen.getAllByRole('button', { name: /移除/ });
    expect(removeButtons.length).toBe(2);
    fireEvent.click(removeButtons[0]);
    // The router.push mock records the new URL; assert the t-11-llm
    // tag is gone but the domain tag is preserved.
    expect(pushMock).toHaveBeenCalled();
    const lastUrl = pushMock.mock.calls[pushMock.mock.calls.length - 1]?.[0] as string;
    expect(lastUrl).not.toContain('t-11-llm');
    // v2 wire format: tag slots are appended without URLSearchParams
    // encoding, so `:` and `/` stay readable in the address bar.
    expect(lastUrl).toContain('domain:d-ai/02-skill');
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Inline create form                                                     */
/* ────────────────────────────────────────────────────────────────────── */

describe('inline create form', () => {
  beforeEach(() => {
    spTemplate = '?tag=%2Btask%3At-11-llm';
  });

  it('opens the form with auto-name pre-filled', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByText('收藏当前筛选'));
    const input = screen.getByPlaceholderText('LLM') as HTMLInputElement;
    expect(input.value).toBe('LLM');
    expect(screen.getByText(/自动命名/)).toBeTruthy();
  });

  it('Enter saves via addTagFavoriteAction (admin)', async () => {
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByText('收藏当前筛选'));
    const input = screen.getByPlaceholderText('LLM') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: '我的 LLM 收藏' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(addTagFavoriteAction).toHaveBeenCalledTimes(1);
    const call = (addTagFavoriteAction.mock.calls[0] as unknown[])[0] as {
      name: string;
      tags: Array<{ dim: string; slug: string; mode: string }>;
    };
    expect(call.name).toBe('我的 LLM 收藏');
    expect(call.tags).toEqual([{ dim: 'task', slug: 't-11-llm', mode: 'include' }]);
  });

  it('Esc cancels without saving', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByText('收藏当前筛选'));
    const input = screen.getByPlaceholderText('LLM') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(addTagFavoriteAction).not.toHaveBeenCalled();
    expect(screen.queryByText(/自动命名/)).toBeNull();
  });

  it('falls back to auto-name when the user submits with empty input', async () => {
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByText('收藏当前筛选'));
    const input = screen.getByPlaceholderText('LLM') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: '   ' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    const call = (addTagFavoriteAction.mock.calls[0] as unknown[])[0] as { name: string };
    expect(call.name).toBe('LLM');
  });

  it('non-admin save writes to localStorage via the hook', async () => {
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByText('收藏当前筛选'));
    const input = screen.getByPlaceholderText('LLM') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: 'local-fav' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(addTagFavoriteAction).not.toHaveBeenCalled();
    const stored = window.localStorage.getItem(LOCAL_TAG_FAVORITES_KEY);
    expect(stored).not.toBeNull();
    const parsed = JSON.parse(stored as string) as TagFavorite[];
    expect(parsed).toHaveLength(1);
    expect(parsed[0].name).toBe('local-fav');
  });

  it('shows server error inline on collision (admin)', async () => {
    addTagFavoriteAction.mockRejectedValueOnce(new Error('name already exists: LLM'));
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByText('收藏当前筛选'));
    const input = screen.getByPlaceholderText('LLM') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: 'LLM' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(screen.getByRole('alert').textContent).toContain('already exists');
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Apply / rename / delete                                                */
/* ────────────────────────────────────────────────────────────────────── */

describe('apply / rename / delete', () => {
  beforeEach(() => {
    spTemplate = '';
  });

  it('chip click pushes ?fav=<id>', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'A')]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByText('A'));
    expect(pushMock).toHaveBeenCalledTimes(1);
    const url = pushMock.mock.calls[0]?.[0] as string;
    expect(url).toContain('?');
    expect(url).toContain('fav=a');
  });

  it('chip × triggers confirm and admin delete', async () => {
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'A')]}
        activeId={null}
        isAdmin
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByTitle('tagFavorites.delete.aria'));
    expect(confirmMock).toHaveBeenCalledWith('tagFavorites.delete.confirm');
    await Promise.resolve();
    expect(deleteTagFavoriteAction).toHaveBeenCalledWith({ id: 'a' });
  });

  it('chip × cancels when user declines confirm', () => {
    confirmMock.mockReturnValueOnce(false);
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'A')]}
        activeId={null}
        isAdmin
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByTitle('tagFavorites.delete.aria'));
    expect(deleteTagFavoriteAction).not.toHaveBeenCalled();
  });

  it('non-admin delete writes to localStorage via the hook', () => {
    window.localStorage.setItem(
      LOCAL_TAG_FAVORITES_KEY,
      JSON.stringify([makeFavorite('a', 'A')]),
    );
    render(
      <TagFavoritesBar
        serverFavorites={[]}
        activeId={null}
        isAdmin={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    fireEvent.click(screen.getByTitle('tagFavorites.delete.aria'));
    expect(deleteTagFavoriteAction).not.toHaveBeenCalled();
    const stored = JSON.parse(
      window.localStorage.getItem(LOCAL_TAG_FAVORITES_KEY) as string,
    ) as TagFavorite[];
    expect(stored).toEqual([]);
  });

  it('active hero card double-click opens rename input; Enter commits', async () => {
    // The new layout moved rename onto the active hero card (not the
    // compact list chips) so the user can rename the *current* filter
    // they're looking at without first having to activate it.
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'A')]}
        activeId="a"
        isAdmin
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    // The hero card name button has title="tagFavorites.rename.aria";
    // the chip list button has title="应用 A". Use the rename title
    // to disambiguate.
    const heroNameButton = screen.getByTitle('tagFavorites.rename.aria');
    fireEvent.doubleClick(heroNameButton);
    const input = screen.getByDisplayValue('A') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: 'A2' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(renameTagFavoriteAction).toHaveBeenCalledWith({ id: 'a', name: 'A2' });
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Stale indicator                                                        */
/* ────────────────────────────────────────────────────────────────────── */

describe('stale indicator', () => {
  it('shows the drifted hint when isStale is true on the active chip', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'A', { tags: [{ dim: 'shape', slug: 's-artifact', mode: 'include' }] })]}
        activeId="a"
        isAdmin={false}
        isStale
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.getByText(/URL 已偏离/)).toBeTruthy();
  });

  it('does NOT show the drifted hint when isStale is false', () => {
    render(
      <TagFavoritesBar
        serverFavorites={[makeFavorite('a', 'A')]}
        activeId="a"
        isAdmin={false}
        isStale={false}
        taxonomy={TAXONOMY}
        locale="zh"
      />,
    );
    expect(screen.queryByText(/URL 已偏离/)).toBeNull();
  });
});
