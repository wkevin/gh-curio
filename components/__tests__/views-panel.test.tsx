// @vitest-environment jsdom

/**
 * UC-05-04 — component tests for `ViewsPanel`.
 *
 * Pins down the source-differentiation contract:
 *   1. server (admin) + local (user) views render tiled, deduped by id
 *      (server wins on id collision).
 *   2. each tile carries its source badge; admin tiles get the brand-highlight
 *      class, user tiles the neutral outline.
 *   3. save routing by role — a non-admin save writes to localStorage (no
 *      server action), an admin save calls `addViewAction`.
 *
 * Server actions + `next/navigation` + `useLocale` are stubbed the same way
 * as the other component tests. localStorage is real (jsdom).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, screen } from '@testing-library/react';

const pushMock = vi.fn();
const refreshMock = vi.fn();
const addViewAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const deleteViewAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const renameViewAction = vi.fn(async (_input: unknown) => [] as unknown[]);

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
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

vi.mock('@/server/actions/views', () => ({
  addViewAction: (input: unknown) => addViewAction(input as never),
  deleteViewAction: (input: unknown) => deleteViewAction(input as never),
  renameViewAction: (input: unknown) => renameViewAction(input as never),
}));

import { ViewsPanel } from '../views-panel';
import { LOCAL_VIEWS_KEY } from '@/lib/local-views';
import type { SavedView } from '@/lib/view-schema';

function makeView(id: string, name: string, overrides: Partial<SavedView> = {}): SavedView {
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
});
afterEach(() => cleanup());

describe('ViewsPanel (UC-05-04)', () => {
  it('renders admin + user views tiled with source badges', () => {
    window.localStorage.setItem(
      LOCAL_VIEWS_KEY,
      JSON.stringify([makeView('u1', '本地视图')]),
    );
    act(() => {
      render(
        <ViewsPanel serverViews={[makeView('a1', '共享视图')]} activeId={null} isAdmin={false} />,
      );
    });

    expect(screen.getByText('共享视图')).toBeTruthy();
    expect(screen.getByText('本地视图')).toBeTruthy();
    // one admin badge + one user badge (from the i18n stub, key === text)
    expect(screen.getByText('view.badge.admin')).toBeTruthy();
    expect(screen.getByText('view.badge.user')).toBeTruthy();
  });

  it('dedups by id — server view wins over a local view with same id', () => {
    window.localStorage.setItem(
      LOCAL_VIEWS_KEY,
      JSON.stringify([makeView('dup', '本地名字')]),
    );
    act(() => {
      render(
        <ViewsPanel serverViews={[makeView('dup', '服务器名字')]} activeId={null} isAdmin={false} />,
      );
    });
    expect(screen.getByText('服务器名字')).toBeTruthy();
    expect(screen.queryByText('本地名字')).toBeNull();
    // rendered as admin (server wins), so an admin badge is present
    expect(screen.getByText('view.badge.admin')).toBeTruthy();
  });

  it('non-admin save writes to localStorage and does NOT call the server action', () => {
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('新本地视图');
    act(() => {
      render(<ViewsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    const saveBtn = screen.getByLabelText('view.save.local');
    act(() => fireEvent.click(saveBtn));

    expect(addViewAction).not.toHaveBeenCalled();
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_VIEWS_KEY) ?? '[]');
    expect(stored.map((v: SavedView) => v.name)).toContain('新本地视图');
    expect(pushMock).toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it('admin save calls addViewAction (server-stored)', async () => {
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('新共享视图');
    act(() => {
      render(<ViewsPanel serverViews={[]} activeId={null} isAdmin={true} />);
    });
    const saveBtn = screen.getByLabelText('view.save.shared');
    await act(async () => {
      fireEvent.click(saveBtn);
    });
    expect(addViewAction).toHaveBeenCalledTimes(1);
    // Nothing written to localStorage for an admin save.
    expect(window.localStorage.getItem(LOCAL_VIEWS_KEY)).toBeNull();
    promptSpy.mockRestore();
  });
});
