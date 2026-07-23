// @vitest-environment jsdom

/**
 * UC-05-04 — component tests for `TagsPanel`.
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
const updateViewTagsAction = vi.fn(async (_input: unknown) => [] as unknown[]);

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
  updateViewTagsAction: (input: unknown) => updateViewTagsAction(input as never),
}));

import { TagsPanel } from '../tags-panel';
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

describe('TagsPanel (UC-05-04)', () => {
  it('renders admin + user views tiled with source badges', () => {
    window.localStorage.setItem(
      LOCAL_VIEWS_KEY,
      JSON.stringify([makeView('u1', '本地视图')]),
    );
    act(() => {
      render(
        <TagsPanel serverViews={[makeView('a1', '共享视图')]} activeId={null} isAdmin={false} />,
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
        <TagsPanel serverViews={[makeView('dup', '服务器名字')]} activeId={null} isAdmin={false} />,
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
      render(<TagsPanel serverViews={[]} activeId={null} isAdmin={false} />);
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
      render(<TagsPanel serverViews={[]} activeId={null} isAdmin={true} />);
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

  it('UC-05-04 优化升级 — tag-edit mode: clicking the Tag icon opens TagEditForm, +/- a tag, save writes via updateViewTagsAction (admin) / setLocalViewTags (local)', async () => {
    // Start with a server-stored (admin) collection that has 2 tags.
    const initial: SavedView = makeView('v1', '我的集合', {
      tags: [
        { dim: 'shape', slug: 'lib', mode: 'include' },
        { dim: 'task', slug: 'generation', mode: 'include' },
      ],
    });
    act(() => {
      render(<TagsPanel serverViews={[initial]} activeId={null} isAdmin={true} />);
    });
    // Click the Tag icon (the new edit-tags button). aria-label has
    // a suffix in the stubbed locale ("view.rename.aria: <name> — 编辑 tag").
    const tagBtn = screen.getByLabelText('view.rename.aria: 我的集合 — 编辑 tag');
    act(() => fireEvent.click(tagBtn));
    // The form renders the current 2 tags as chips; their dim/slug text
    // is rendered inside monospaced spans.
    expect(screen.getByText('lib')).toBeTruthy();
    expect(screen.getByText('generation')).toBeTruthy();
    // Drop the "lib" tag via its remove (X) button.
    act(() => fireEvent.click(screen.getByLabelText('移除 shape/lib')));
    expect(screen.queryByText('lib')).toBeNull();
    // Add a new tag via the + add form: shape / cli, mode defaults to include.
    const slugInput = screen.getByPlaceholderText('slug');
    act(() => {
      fireEvent.change(slugInput, { target: { value: 'cli' } });
      fireEvent.keyDown(slugInput, { key: 'Enter' });
    });
    expect(screen.getByText('cli')).toBeTruthy();
    // Save: should call updateViewTagsAction with the new tag list.
    act(() => fireEvent.click(screen.getByText('保存')));
    expect(updateViewTagsAction).toHaveBeenCalledTimes(1);
    const lastCall = updateViewTagsAction.mock.calls.at(-1)?.[0] as {
      id: string;
      tags: Array<{ dim: string; slug: string; mode: string }>;
    };
    expect(lastCall.id).toBe('v1');
    expect(lastCall.tags.map((t) => `${t.dim}:${t.slug}`)).toEqual([
      'task:generation',
      'shape:cli',
    ]);
  });

  it('UC-05-04 优化升级 — user collection tag edit writes to localStorage (not server)', async () => {
    const initial: SavedView = makeView('u1', '本地', {
      tags: [{ dim: 'shape', slug: 'lib', mode: 'include' }],
    });
    window.localStorage.setItem(LOCAL_VIEWS_KEY, JSON.stringify([initial]));
    act(() => {
      render(<TagsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    const tagBtn = screen.getByLabelText('view.rename.aria: 本地 — 编辑 tag');
    act(() => fireEvent.click(tagBtn));
    // Remove the only tag.
    act(() => fireEvent.click(screen.getByLabelText('移除 shape/lib')));
    act(() => fireEvent.click(screen.getByText('保存')));
    expect(updateViewTagsAction).not.toHaveBeenCalled();
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_VIEWS_KEY) ?? '[]');
    expect(stored[0].tags).toEqual([]);
  });
});
