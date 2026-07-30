// @vitest-environment jsdom

/**
 * UC-05-04 优化升级 #8 (2026-07-30 flesh, "fully inline" redesign) —
 * tests for `TagCollectionsPanel`.
 *
 * The redesigned panel has zero menus and zero nested sub-forms. Every
 * action lives on the row itself:
 *   - save bar appears at top when `?tag=...` has any value
 *   - view name: click → apply, double-click → inline rename
 *   - chip text: click → toggle include/exclude
 *   - chip ×: remove the tag
 *   - "+ 添加 tag" pill → inline picker (dim select + slug input + Enter)
 *   - row ×: delete (with confirm)
 *   - active row: extra "退出" + "更新当前筛选" buttons
 *
 * Pins down:
 *   - Save bar is hidden when no selection; appears + autofocuses on
 *     the first tag landing in the URL
 *   - Save → admin calls server action; non-admin writes localStorage
 *   - Save error renders inline (no swallowed failure)
 *   - Chip click toggles mode (include → exclude, and back)
 *   - Chip × removes the tag and commits
 *   - Inline picker adds a tag on Enter
 *   - Duplicate warning when adding same (dim, slug)
 *   - Double-click name → inline rename → Enter commits
 *   - Row × deletes with confirm
 *   - Active row has 退出 + 更新当前筛选 actions
 *   - dedup by id (server wins)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, screen } from '@testing-library/react';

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

import { TagCollectionsPanel } from '../tag-collections-panel';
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

/* ────────────────────────────────────────────────────────────────────── */
/*  Save bar                                                                */
/* ────────────────────────────────────────────────────────────────────── */

describe('save bar (用当前 tag 保存为新视图)', () => {
  it('is hidden when no tag is in the URL', () => {
    spTemplate = '';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    expect(screen.queryByText(/用当前/)).toBeNull();
  });

  it('appears with the tag count when `?tag=...` is non-empty', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    expect(screen.getByText(/用当前 1 个 tag/)).toBeTruthy();
  });

  it('autofocuses the name input so the user can type immediately', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    const input = screen.getByPlaceholderText('我的视图') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
  });

  it('non-admin save writes to localStorage with the typed name', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    const input = screen.getByPlaceholderText('我的视图');
    act(() => {
      fireEvent.change(input, { target: { value: '我的工作集' } });
      fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    });
    expect(addTagPresetAction).not.toHaveBeenCalled();
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY) ?? '[]');
    expect(stored.map((v: RepoPreset) => v.name)).toContain('我的工作集');
  });

  it('non-admin save falls back to default name when input is empty', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    });
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY) ?? '[]');
    expect(stored.map((v: RepoPreset) => v.name)).toContain('我的视图');
  });

  it('admin save calls addTagPresetAction with the current URL state', async () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={true} />);
    });
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText('我的视图'), {
        target: { value: '新共享视图' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    });
    expect(addTagPresetAction).toHaveBeenCalledTimes(1);
    const lastCall = addTagPresetAction.mock.calls.at(-1)?.[0] as {
      name: string;
      tags: Array<{ dim: string; slug: string }>;
    };
    expect(lastCall.name).toBe('新共享视图');
    expect(lastCall.tags).toEqual([{ dim: 'shape', slug: 'lib', mode: 'include' }]);
  });

  it('admin save error renders inline (no swallowed failure)', async () => {
    addTagPresetAction.mockRejectedValueOnce(new Error('server-side failure'));
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={true} />);
    });
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText('我的视图'), {
        target: { value: 'oops' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(
      await screen.findByRole('alert').then((el) => el.textContent),
    ).toContain('server-side failure');
  });

  it('Enter in the input submits the save', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    const input = screen.getByPlaceholderText('我的视图');
    act(() => {
      fireEvent.change(input, { target: { value: '回车提交' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY) ?? '[]');
    expect(stored.map((v: RepoPreset) => v.name)).toContain('回车提交');
  });

  it('Escape in the input clears the draft name (does NOT dismiss the bar)', () => {
    spTemplate = 'tag=%2Bshape%2Flib';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    const input = screen.getByPlaceholderText('我的视图') as HTMLInputElement;
    act(() => {
      fireEvent.change(input, { target: { value: 'pending' } });
      fireEvent.keyDown(input, { key: 'Escape' });
    });
    expect(input.value).toBe('');
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  View list — render                                                      */
/* ────────────────────────────────────────────────────────────────────── */

describe('view list rendering', () => {
  it('renders header with count badge and 「其他视图」 list', () => {
    spTemplate = '';
    act(() => {
      render(
        <TagCollectionsPanel
          serverViews={[makeView('a1', '共享视图')]}
          activeId={null}
          isAdmin={false}
        />,
      );
    });
    expect(screen.getByText('view.bar.label')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('共享视图')).toBeTruthy();
  });

  it('admin + user views render in the merged list', () => {
    window.localStorage.setItem(
      LOCAL_TAG_PRESETS_KEY,
      JSON.stringify([makeView('u1', '本地视图')]),
    );
    act(() => {
      render(
        <TagCollectionsPanel
          serverViews={[makeView('a1', '共享视图')]}
          activeId={null}
          isAdmin={false}
        />,
      );
    });
    expect(screen.getByText('共享视图')).toBeTruthy();
    expect(screen.getByText('本地视图')).toBeTruthy();
    expect(screen.getByText('共享')).toBeTruthy(); // shared badge
  });

  it('dedups by id — server view wins over a local view with same id', () => {
    window.localStorage.setItem(
      LOCAL_TAG_PRESETS_KEY,
      JSON.stringify([makeView('dup', '本地名字')]),
    );
    act(() => {
      render(
        <TagCollectionsPanel
          serverViews={[makeView('dup', '服务器名字')]}
          activeId={null}
          isAdmin={false}
        />,
      );
    });
    expect(screen.getByText('服务器名字')).toBeTruthy();
    expect(screen.queryByText('本地名字')).toBeNull();
  });

  it('empty state when no views exist', () => {
    spTemplate = '';
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    expect(screen.getByText('view.empty')).toBeTruthy();
  });

  it('active view is rendered FIRST with a ★ prefix', () => {
    act(() => {
      render(
        <TagCollectionsPanel
          serverViews={[
            makeView('a1', '活跃视图', { tags: [{ dim: 'shape', slug: 'lib', mode: 'include' }] }),
            makeView('a2', '另一个'),
          ]}
          activeId="a1"
          isAdmin={false}
        />,
      );
    });
    // The hero is the first <li>; check its textContent for the star
    const heroLi = screen.getByText('活跃视图').closest('li');
    expect(heroLi?.textContent).toMatch(/★.*活跃视图/);
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Inline tag chip editing                                                */
/* ────────────────────────────────────────────────────────────────────── */

describe('inline tag chip editing', () => {
  const v1: RepoPreset = makeView('v1', '我的视图', {
    tags: [
      { dim: 'shape', slug: 'lib', mode: 'include' },
      { dim: 'task', slug: 'generation', mode: 'include' },
    ],
  });

  it('renders each tag as a chip with [+] add affordance below', () => {
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={false} />,
      );
    });
    expect(screen.getByText('lib')).toBeTruthy();
    expect(screen.getByText('generation')).toBeTruthy();
    expect(screen.getByRole('button', { name: /添加 tag/ })).toBeTruthy();
  });

  it('clicking a chip toggles its mode (include → exclude)', () => {
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={true} />,
      );
    });
    // Chip button has aria-label "包含 shape/lib (点击切换)" etc.
    const chipBtn = screen.getByRole('button', { name: /包含 shape\/lib/ });
    act(() => fireEvent.click(chipBtn));
    expect(updateTagPresetTagsAction).toHaveBeenCalled();
    const lastCall = updateTagPresetTagsAction.mock.calls.at(-1)?.[0] as {
      id: string;
      tags: Array<{ dim: string; slug: string; mode: string }>;
    };
    expect(lastCall.id).toBe('v1');
    const libTag = lastCall.tags.find((t) => t.slug === 'lib');
    expect(libTag?.mode).toBe('exclude');
  });

  it('clicking a chip × removes the tag', () => {
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={true} />,
      );
    });
    act(() => fireEvent.click(screen.getByLabelText('移除 shape/lib')));
    expect(updateTagPresetTagsAction).toHaveBeenCalled();
    const lastCall = updateTagPresetTagsAction.mock.calls.at(-1)?.[0] as {
      tags: Array<{ dim: string; slug: string }>;
    };
    expect(lastCall.tags.map((t) => t.slug)).not.toContain('lib');
    expect(lastCall.tags.map((t) => t.slug)).toContain('generation');
  });

  it('localStorage view edits do NOT call the server action', () => {
    window.localStorage.setItem(LOCAL_TAG_PRESETS_KEY, JSON.stringify([v1]));
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    act(() => fireEvent.click(screen.getByLabelText('移除 shape/lib')));
    expect(updateTagPresetTagsAction).not.toHaveBeenCalled();
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY) ?? '[]');
    expect(stored[0].tags.map((t: { slug: string }) => t.slug)).toEqual(['generation']);
  });

  it('clicking "+ 添加 tag" opens an inline picker (dim + slug + Enter)', () => {
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={true} />,
      );
    });
    act(() => fireEvent.click(screen.getByRole('button', { name: /添加 tag/ })));
    expect(screen.getByText('shape')).toBeTruthy();
    const slugInput = screen.getByPlaceholderText('slug') as HTMLInputElement;
    expect(document.activeElement).toBe(slugInput);

    act(() => {
      fireEvent.change(slugInput, { target: { value: 'cli' } });
      fireEvent.keyDown(slugInput, { key: 'Enter' });
    });
    const lastCall = updateTagPresetTagsAction.mock.calls.at(-1)?.[0] as {
      tags: Array<{ dim: string; slug: string }>;
    };
    expect(lastCall.tags.map((t) => `${t.dim}:${t.slug}`)).toEqual([
      'shape:lib',
      'task:generation',
      'shape:cli',
    ]);
  });

  it('picker shows duplicate warning when adding same (dim, slug)', () => {
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={false} />,
      );
    });
    act(() => fireEvent.click(screen.getByRole('button', { name: /添加 tag/ })));
    const slugInput = screen.getByPlaceholderText('slug');
    act(() => {
      fireEvent.change(slugInput, { target: { value: 'lib' } });
      fireEvent.keyDown(slugInput, { key: 'Enter' });
    });
    expect(screen.getByText(/同 dim 已有此 slug/)).toBeTruthy();
  });

  it('Esc in the picker closes it without adding', () => {
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={false} />,
      );
    });
    act(() => fireEvent.click(screen.getByRole('button', { name: /添加 tag/ })));
    act(() => {
      fireEvent.change(screen.getByPlaceholderText('slug'), {
        target: { value: 'cli' },
      });
      fireEvent.keyDown(screen.getByPlaceholderText('slug'), { key: 'Escape' });
    });
    // Picker is closed (the [+] pill returns).
    expect(screen.queryByPlaceholderText('slug')).toBeNull();
    expect(screen.getByRole('button', { name: /添加 tag/ })).toBeTruthy();
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Inline rename                                                          */
/* ────────────────────────────────────────────────────────────────────── */

describe('inline rename', () => {
  it('double-click the name enters inline edit mode', () => {
    const v1 = makeView('v1', '原名字');
    act(() => {
      render(<TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={true} />);
    });
    act(() => {
      fireEvent.doubleClick(screen.getByRole('button', { name: /视图 原名字/ }));
    });
    const input = screen.getByDisplayValue('原名字') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
  });

  it('typing + Enter commits the new name via the server action', async () => {
    const v1 = makeView('v1', '原名字');
    act(() => {
      render(<TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={true} />);
    });
    act(() => {
      fireEvent.doubleClick(screen.getByRole('button', { name: /视图 原名字/ }));
    });
    const input = screen.getByDisplayValue('原名字');
    await act(async () => {
      fireEvent.change(input, { target: { value: '新名字' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(renameTagPresetAction).toHaveBeenCalledWith({ id: 'v1', name: '新名字' });
  });

  it('Esc cancels without committing', () => {
    const v1 = makeView('v1', '原名字');
    act(() => {
      render(<TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={true} />);
    });
    act(() => {
      fireEvent.doubleClick(screen.getByRole('button', { name: /视图 原名字/ }));
    });
    const input = screen.getByDisplayValue('原名字');
    act(() => {
      fireEvent.change(input, { target: { value: '新名字' } });
      fireEvent.keyDown(input, { key: 'Escape' });
    });
    expect(renameTagPresetAction).not.toHaveBeenCalled();
    expect(screen.getByText('原名字')).toBeTruthy();
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Delete                                                                 */
/* ────────────────────────────────────────────────────────────────────── */

describe('row delete', () => {
  it('row × confirms before removing (no silent deletion)', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const v1 = makeView('v1', '我的视图');
    act(() => {
      render(<TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={false} />);
    });
    act(() => fireEvent.click(screen.getByLabelText('删除 我的视图')));
    expect(confirmSpy).toHaveBeenCalled();
    expect(deleteTagPresetAction).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('confirming delete removes an admin view via server action', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const v1 = makeView('v1', '我的视图');
    act(() => {
      render(<TagCollectionsPanel serverViews={[v1]} activeId={null} isAdmin={true} />);
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText('删除 我的视图'));
    });
    expect(deleteTagPresetAction).toHaveBeenCalledWith({ id: 'v1' });
  });

  it('confirming delete removes a local view via localStorage', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const v1 = makeView('u1', '本地');
    window.localStorage.setItem(LOCAL_TAG_PRESETS_KEY, JSON.stringify([v1]));
    act(() => {
      render(<TagCollectionsPanel serverViews={[]} activeId={null} isAdmin={false} />);
    });
    act(() => fireEvent.click(screen.getByLabelText('删除 本地')));
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_TAG_PRESETS_KEY) ?? '[]');
    expect(stored).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────── */
/*  Active row actions                                                     */
/* ────────────────────────────────────────────────────────────────────── */

describe('active row actions', () => {
  const active: RepoPreset = makeView('a1', '我的视图', {
    tags: [{ dim: 'shape', slug: 'lib', mode: 'include' }],
  });

  it('shows 退出 + 更新当前筛选 only on the active row', () => {
    act(() => {
      render(
        <TagCollectionsPanel
          serverViews={[active, makeView('a2', '另一个')]}
          activeId="a1"
          isAdmin={false}
        />,
      );
    });
    // Exactly one 退出 button.
    expect(screen.getByRole('button', { name: /^退出$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /更新当前筛选/ })).toBeTruthy();
  });

  it('「退出」 clears the active view (drops ?saved=...)', () => {
    spTemplate = 'tag=%2Bshape%2Flib&saved=a1';
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[active]} activeId="a1" isAdmin={false} />,
      );
    });
    act(() => fireEvent.click(screen.getByRole('button', { name: /^退出$/ })));
    expect(pushMock).toHaveBeenCalled();
    const lastCall = pushMock.mock.calls.at(-1)?.[0] as string;
    expect(lastCall).not.toMatch(/[?&]saved=a1/);
  });

  it('「更新当前筛选」 calls updateTagPresetTagsAction with current URL state', async () => {
    spTemplate = 'tag=%2Bshape%2Fcli&saved=a1';
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[active]} activeId="a1" isAdmin={true} />,
      );
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /更新当前筛选/ }));
    });
    expect(updateTagPresetTagsAction).toHaveBeenCalled();
    const lastCall = updateTagPresetTagsAction.mock.calls.at(-1)?.[0] as {
      id: string;
      tags: Array<{ dim: string; slug: string; mode: string }>;
    };
    expect(lastCall.id).toBe('a1');
    expect(lastCall.tags).toEqual([{ dim: 'shape', slug: 'cli', mode: 'include' }]);
  });

  it('「更新当前筛选」 is disabled when no filter drift', () => {
    spTemplate = ''; // no filter
    act(() => {
      render(
        <TagCollectionsPanel serverViews={[active]} activeId="a1" isAdmin={false} />,
      );
    });
    const updateBtn = screen.getByRole('button', { name: /更新当前筛选/ });
    expect((updateBtn as HTMLButtonElement).disabled).toBe(true);
  });
});