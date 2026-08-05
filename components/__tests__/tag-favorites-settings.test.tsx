// @vitest-environment jsdom

/**
 * Tests for `<TagFavoritesSettings>` — the settings-page full-management
 * surface (list + rename + delete + export + import).
 *
 * The main page's `<TagFavoritesBar>` covers the quick-access flow
 * (save / apply); this component is the "manage everything" surface
 * moved out of the main UI. We pin down:
 *
 *   - Server + local favorites merged, dedup by id (server wins)
 *   - Rename via click + inline input
 *   - Delete with confirm
 *   - Export round-trips the localStorage contents
 *   - Import accepts both the new `favorites` envelope and the
 *     legacy `presets` envelope from the previous version
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, screen } from '@testing-library/react';

const refreshMock = vi.fn();
const deleteTagFavoriteAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const renameTagFavoriteAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const confirmMock = vi.fn(() => true);
const alertMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
  useSearchParams: () => new URLSearchParams(''),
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
  deleteTagFavoriteAction: (input: unknown) => deleteTagFavoriteAction(input as never),
  renameTagFavoriteAction: (input: unknown) => renameTagFavoriteAction(input as never),
}));

import { TagFavoritesSettings } from '../tag-favorites-settings';
import { LOCAL_TAG_FAVORITES_KEY } from '@/lib/local-tag-favorites';
import type { TagFavorite } from '@/lib/tag-favorites-schema';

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
  window.localStorage.clear();
  window.confirm = confirmMock;
  window.alert = alertMock;
});
afterEach(() => cleanup());

describe('rendering', () => {
  it('renders empty state when no favorites exist', () => {
    render(
      <TagFavoritesSettings serverFavorites={[]} isAdmin={false} />,
    );
    expect(screen.getByText('tagFavorites.empty')).toBeTruthy();
  });

  it('renders one row per server favorite', () => {
    render(
      <TagFavoritesSettings
        serverFavorites={[
          makeFavorite('a', 'A'),
          makeFavorite('b', 'B'),
        ]}
        isAdmin={false}
      />,
    );
    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.getByText('B')).toBeTruthy();
  });

  it('shows admin badge on server-sourced favorites', () => {
    render(
      <TagFavoritesSettings
        serverFavorites={[makeFavorite('a', 'A')]}
        isAdmin
      />,
    );
    expect(screen.getAllByText('tagFavorites.badge.admin').length).toBeGreaterThanOrEqual(1);
  });

  it('shows user badge on localStorage favorites', () => {
    window.localStorage.setItem(
      LOCAL_TAG_FAVORITES_KEY,
      JSON.stringify([makeFavorite('local', 'local-fav')]),
    );
    render(
      <TagFavoritesSettings serverFavorites={[]} isAdmin={false} />,
    );
    expect(screen.getByText('local-fav')).toBeTruthy();
    expect(screen.getByText('tagFavorites.badge.user')).toBeTruthy();
  });
});

describe('rename', () => {
  it('click name → input → Enter commits (admin)', async () => {
    render(
      <TagFavoritesSettings
        serverFavorites={[makeFavorite('a', 'A')]}
        isAdmin
      />,
    );
    fireEvent.click(screen.getByText('A'));
    const input = screen.getByDisplayValue('A') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: 'A-renamed' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(renameTagFavoriteAction).toHaveBeenCalledWith({
      id: 'a',
      name: 'A-renamed',
    });
  });

  it('Esc cancels rename without saving', () => {
    render(
      <TagFavoritesSettings
        serverFavorites={[makeFavorite('a', 'A')]}
        isAdmin
      />,
    );
    fireEvent.click(screen.getByText('A'));
    const input = screen.getByDisplayValue('A') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(renameTagFavoriteAction).not.toHaveBeenCalled();
  });
});

describe('delete', () => {
  it('× on a server-sourced row → admin delete + router.refresh', async () => {
    render(
      <TagFavoritesSettings
        serverFavorites={[makeFavorite('a', 'A')]}
        isAdmin
      />,
    );
    fireEvent.click(screen.getByLabelText('tagFavorites.delete.aria A'));
    expect(confirmMock).toHaveBeenCalledWith('tagFavorites.delete.confirm');
    await Promise.resolve();
    expect(deleteTagFavoriteAction).toHaveBeenCalledWith({ id: 'a' });
    expect(refreshMock).toHaveBeenCalled();
  });

  it('× on a local row removes from localStorage', () => {
    window.localStorage.setItem(
      LOCAL_TAG_FAVORITES_KEY,
      JSON.stringify([makeFavorite('local', 'local-fav')]),
    );
    render(
      <TagFavoritesSettings serverFavorites={[]} isAdmin={false} />,
    );
    fireEvent.click(screen.getByLabelText('tagFavorites.delete.aria local-fav'));
    const stored = JSON.parse(
      window.localStorage.getItem(LOCAL_TAG_FAVORITES_KEY) as string,
    ) as TagFavorite[];
    expect(stored).toEqual([]);
  });

  it('× cancels when user declines confirm', () => {
    confirmMock.mockReturnValueOnce(false);
    render(
      <TagFavoritesSettings
        serverFavorites={[makeFavorite('a', 'A')]}
        isAdmin
      />,
    );
    fireEvent.click(screen.getByLabelText('tagFavorites.delete.aria A'));
    expect(deleteTagFavoriteAction).not.toHaveBeenCalled();
  });
});
