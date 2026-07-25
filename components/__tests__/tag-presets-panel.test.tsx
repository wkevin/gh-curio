// @vitest-environment jsdom

/**
 * UC-05-04 优化升级 #5 (2026-07-25 flesh) — component tests for
 * `TagCollectionsDropdown` (replaces the old `TagsPanel` flat-row layout).
 *
 * Pins down:
 *   1. server (admin) + local (user) views render deduped by id (server
 *      wins on collision) once the dropdown trigger is clicked
 *   2. 「保存当前为新集合」disabled when no tag selection; enabled after the
 *      user has at least one tag in the URL
 *   3. save routing by role — non-admin save writes to localStorage;
 *      admin save calls `addTagPresetAction`
 *   4. Tag-edit mode: clicking the Tag icon opens the inline form;
 *      +/- a tag, save writes via `updateTagPresetTagsAction`
 *
 * Server actions + `next/navigation` + `useLocale` are stubbed the same
 * way as the other component tests. localStorage is real (jsdom).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, screen } from '@testing-library/react';

/* Shared mock surface — flipping `searchParams` between tests requires
 * reading `spTemplate` on every call, since URLSearchParams is per-call. */
let spTemplate = '';
const pushMock = vi.fn();
const refreshMock = vi.fn();
const addTagPresetAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const deleteTagPresetAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const renameTagPresetAction = vi.fn(async (_input: unknown) => [] as unknown[]);
const updateTagPresetTagsAction = vi.fn(async (_input: unknown) => [] as unknown[]);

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

vi.mock('@/server/actions/views', () => ({
  addTagPresetAction: (input: unknown) => addTagPresetAction(input as never),
  deleteTagPresetAction: (input: unknown) => deleteTagPresetAction(input as never),
  renameTagPresetAction: (input: unknown) => renameTagPresetAction(input as never),
  updateTagPresetTagsAction: (input: unknown) => updateTagPresetTagsAction(input as never),
}));

import { TagCollectionsDropdown } from '../tag-collections-dropdown';
import { LOCAL_TAG_PRESETS_KEY } from '@/lib/local-tag-presets';
import type { RepoPreset } from '@/lib/tag-presets-schema';

function makeView(id: string, name: string, overrides: Partial<RepoPreset> = {}): RepoPreset {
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
});
afterEach(() => cleanup());

/** Click the trigger button to open the popover, then return for chaining. */
function openDropdown() {
  const trigger = screen.getByRole('button', { name: /view.bar.label/i });
  act(() => fireEvent.click(trigger));
  return trigger;
}

describe('TagCollectionsDropdown (UC-05-04 优化升级 #5)', () => {
  it('shows only the trigger button at the top (no inline tile row)', () => {
    spTemplate = '';
    act(() => {
      render(
        <TagCollectionsDropdown serverViews={[makeView('a1', '共享视图')]} activeId={null} isAdmin={false} />,
      );
    });
    // Trigger is present.
    expect(screen.getByRole('button', { name: /view.bar.label/i })).toBeTruthy();
    // No tile text rendered before the trigger is clicked (popover is closed by default).
    expect(screen.queryByText('共享视图')).toBeNull();
  });

  it('opens on click and shows admin + user views with source badges', () => {
    window.localStorage.setItem(
      LOCAL_TAG_PRESETS_KEY,
      JSON.stringify([makeView('u1', '本地视图')]),
    );
    act(() => {
      render(
        <TagCollectionsDropdown serverViews={[makeView('a1', '共享视图')]} activeId={null} isAdmin={false} />,
      );
    });
    openDropdown();
    expect(screen.getByText('共享视图')).toBeTruthy();
    expect(screen.getByText('本地视图')).toBeTruthy();
    expect(screen.getByText('view.badge.admin')).toBeTruthy();
    expect(screen.getByText('view.badge.user')).toBeTruthy();
  });

  it('dedups by id — server view wins over a local view with same id', () => {
    window.localStorage.setItem(
      LOCAL_TAG_PRESETS_KEY,
      JSON.stringify([makeView('dup', '本地名字')]),
    );
    act(() => {
      render(
        <TagCollectionsDropdown serverViews={[makeView('dup', '服务器名字')]} activeId={null} isAdmin={false} />,
      );
    });
    openDropdown();
    expect(screen.getByText('服务器名字')).toBeTruthy();
    expect(screen.queryByText('本地名字')).toBeNull();
    expect(screen.getByText('view.badge.admin')).toBeTruthy();
  });

  it('「保存当前为新集合」is disabled when no tag is selected', () => {
    spTemplate = '';
    act(() => {
      render(<TagCollectionsDropdown serverViews={[]} activeId={null} isAdmin={false} />);
    });
    openDropdown();
    const saveBtn = screen.getByLabelText('view.save.local');
    expect((saveBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it('「保存当前为新集合」is enabled after a tag lands in the URL', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsDropdown serverViews={[]} activeId={null} isAdmin={false} />);
    });
    openDropdown();
    const saveBtn = screen.getByLabelText('view.save.local');
    expect((saveBtn as HTMLButtonElement).disabled).toBe(false);
  });

  it('non-admin save writes to localStorage and does NOT call the server action', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('新本地视图');
    act(() => {
      render(<TagCollectionsDropdown serverViews={[]} activeId={null} isAdmin={false} />);
    });
    openDropdown();
    const saveBtn = screen.getByLabelText('view.save.local');
    act(() => fireEvent.click(saveBtn));

    expect(addTagPresetAction).not.toHaveBeenCalled();
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY) ?? '[]');
    expect(stored.map((v: RepoPreset) => v.name)).toContain('新本地视图');
    expect(pushMock).toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it('admin save calls addTagPresetAction (server-stored)', async () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('新共享视图');
    act(() => {
      render(<TagCollectionsDropdown serverViews={[]} activeId={null} isAdmin={true} />);
    });
    openDropdown();
    const saveBtn = screen.getByLabelText('view.save.shared');
    await act(async () => {
      fireEvent.click(saveBtn);
    });
    expect(addTagPresetAction).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY)).toBeNull();
    promptSpy.mockRestore();
  });

  it('UC-05-04 优化升级 — tag-edit mode: clicking the Tag icon opens TagEditForm, +/- a tag, save writes via updateTagPresetTagsAction', async () => {
    const initial: RepoPreset = makeView('v1', '我的集合', {
      tags: [
        { dim: 'shape', slug: 'lib', mode: 'include' },
        { dim: 'task', slug: 'generation', mode: 'include' },
      ],
    });
    act(() => {
      render(<TagCollectionsDropdown serverViews={[initial]} activeId={null} isAdmin={true} />);
    });
    openDropdown();
    const tagBtn = screen.getByLabelText('view.rename.aria: 我的集合 — 编辑 tag');
    act(() => fireEvent.click(tagBtn));
    expect(screen.getByText('lib')).toBeTruthy();
    expect(screen.getByText('generation')).toBeTruthy();
    act(() => fireEvent.click(screen.getByLabelText('移除 shape/lib')));
    expect(screen.queryByText('lib')).toBeNull();
    const slugInput = screen.getByPlaceholderText('slug');
    act(() => {
      fireEvent.change(slugInput, { target: { value: 'cli' } });
      fireEvent.keyDown(slugInput, { key: 'Enter' });
    });
    expect(screen.getByText('cli')).toBeTruthy();
    act(() => fireEvent.click(screen.getByText('保存')));
    expect(updateTagPresetTagsAction).toHaveBeenCalledTimes(1);
    const lastCall = updateTagPresetTagsAction.mock.calls.at(-1)?.[0] as {
      id: string;
      tags: Array<{ dim: string; slug: string; mode: string }>;
    };
    expect(lastCall.id).toBe('v1');
    expect(lastCall.tags.map((t) => `${t.dim}:${t.slug}`)).toEqual([
      'task:generation',
      'shape:cli',
    ]);
  });

  it('user collection tag edit writes to localStorage (not server)', async () => {
    const initial: RepoPreset = makeView('u1', '本地', {
      tags: [{ dim: 'shape', slug: 'lib', mode: 'include' }],
    });
    window.localStorage.setItem(LOCAL_TAG_PRESETS_KEY, JSON.stringify([initial]));
    act(() => {
      render(<TagCollectionsDropdown serverViews={[]} activeId={null} isAdmin={false} />);
    });
    openDropdown();
    const tagBtn = screen.getByLabelText('view.rename.aria: 本地 — 编辑 tag');
    act(() => fireEvent.click(tagBtn));
    act(() => fireEvent.click(screen.getByLabelText('移除 shape/lib')));
    act(() => fireEvent.click(screen.getByText('保存')));
    expect(updateTagPresetTagsAction).not.toHaveBeenCalled();
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY) ?? '[]');
    expect(stored[0].tags).toEqual([]);
  });
});
