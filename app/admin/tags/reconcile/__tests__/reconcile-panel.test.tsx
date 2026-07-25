// @vitest-environment jsdom

/**
 * UC-16-01 优化升级 — reconcile-panel multi-repo bulk-edit.
 *
 * Verifies the new "expand + per-repo checkbox" path: admins uncheck
 * repos to exclude them from a per-slug bulk operation. The
 * `reconcileTagsAction` is called with server `ReconcileDecision` rows
 * where `slug` is the **orphan tag slug** and `repoSlug` (when
 * per-repo exclusion is in effect) scopes the action to that one repo.
 * The panel fixes the original bug where it had been emitting
 * `slug: owner/name` and silently dropping every decision in the
 * server's not-found check.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, screen } from '@testing-library/react';

const pushMock = vi.fn();
const refreshMock = vi.fn();
const reconcileTagsAction = vi.fn(async (_input: unknown) => ({
  scanned: 3,
  orphanSlugs: ['old-shape'],
  affected: 2,
  failed: [],
} as unknown));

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

vi.mock('@/server/actions/repos', () => ({
  reconcileTagsAction: (input: unknown) => reconcileTagsAction(input as never),
}));

import { ReconcilePanel, type OrphanDisplay } from '../reconcile-panel';

const initial: OrphanDisplay = {
  scannedCount: 3,
  knownSlugs: ['lib', 'cli', 'mcp'],
  orphanSlugs: ['old-shape'],
  bySlug: {
    'old-shape': {
      dim: 'shape',
      repoSlugs: ['stablyai/orca', 'karpathy/autoresearch', 'op7418/guizang'],
    },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});
afterEach(() => cleanup());

describe('ReconcilePanel bulk-edit (UC-16-01)', () => {
  it('click chevron expands row → shows per-repo checkboxes (all checked by default)', () => {
    act(() => {
      render(<ReconcilePanel initial={initial} />);
    });
    // Initially no repo list visible.
    expect(screen.queryByText('stablyai/orca')).toBeNull();
    // Click the expand chevron (aria-label 「展开 old-shape 详情」).
    act(() => fireEvent.click(screen.getByLabelText('展开 old-shape 详情')));
    // Now the three repos are listed.
    expect(screen.getByText('stablyai/orca')).toBeTruthy();
    expect(screen.getByText('karpathy/autoresearch')).toBeTruthy();
    expect(screen.getByText('op7418/guizang')).toBeTruthy();
    // Counter shows 3 / 3 included.
    expect(screen.getByText(/\(3\/3 含入\)/)).toBeTruthy();
  });

  it('unchecking 2 repos + applying delete emits 1 server decision scoped to the 1 still-checked repo', async () => {
    act(() => {
      render(<ReconcilePanel initial={initial} />);
    });
    act(() => fireEvent.click(screen.getByLabelText('展开 old-shape 详情')));
    // Pick action: delete (default is skip).
    act(() => {
      const select = screen.getByDisplayValue('跳过') as HTMLSelectElement;
      fireEvent.change(select, { target: { value: 'delete' } });
    });
    // Uncheck the first 2 repos (checkboxes are at the start of each label).
    const checkboxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
    expect(checkboxes).toHaveLength(3);
    act(() => fireEvent.click(checkboxes[0]));
    act(() => fireEvent.click(checkboxes[1]));
    // Counter reflects the partial inclusion.
    expect(screen.getByText(/\(1\/3 含入\)/)).toBeTruthy();
    // Unchecked ones render with line-through.
    expect(screen.getByText('stablyai/orca').className).toContain('line-through');
    // Apply.
    act(() => fireEvent.click(screen.getByText('批量应用')));
    expect(reconcileTagsAction).toHaveBeenCalledTimes(1);
    const lastCall = reconcileTagsAction.mock.calls.at(-1)?.[0] as Array<{
      slug: string;
      action: string;
      repoSlug?: string;
    }>;
    // Per-(slug, repo) scope: 1 decision per included repo, slug is the
    // orphan tag (NOT the repo slug), repoSlug scopes it.
    expect(lastCall).toHaveLength(1);
    expect(lastCall[0]).toEqual({
      slug: 'old-shape',
      action: 'delete',
      repoSlug: 'op7418/guizang',
    });
  });

  it('全选 → bulk path: single decision per orphan slug (no repoSlug)', async () => {
    act(() => {
      render(<ReconcilePanel initial={initial} />);
    });
    act(() => fireEvent.click(screen.getByLabelText('展开 old-shape 详情')));
    act(() => {
      const select = screen.getByDisplayValue('跳过') as HTMLSelectElement;
      fireEvent.change(select, { target: { value: 'delete' } });
    });
    // Default state: no exclusions ⇒ bulk path (1 decision, scope = all repos).
    act(() => fireEvent.click(screen.getByText('批量应用')));
    const lastCall = reconcileTagsAction.mock.calls.at(-1)?.[0] as Array<{
      slug: string;
      action: string;
      repoSlug?: string;
    }>;
    expect(lastCall).toHaveLength(1);
    expect(lastCall[0]).toEqual({ slug: 'old-shape', action: 'delete' });
    expect(lastCall[0].repoSlug).toBeUndefined();
  });

  it('全不选 → empty decision list (server gets a no-op call confirmation)', async () => {
    act(() => {
      render(<ReconcilePanel initial={initial} />);
    });
    act(() => fireEvent.click(screen.getByLabelText('展开 old-shape 详情')));
    act(() => {
      const select = screen.getByDisplayValue('跳过') as HTMLSelectElement;
      fireEvent.change(select, { target: { value: 'delete' } });
    });
    act(() => fireEvent.click(screen.getByText('全不选')));
    act(() => fireEvent.click(screen.getByText('批量应用')));
    expect(reconcileTagsAction).toHaveBeenCalledTimes(1);
    const lastCall = reconcileTagsAction.mock.calls.at(-1)?.[0] as unknown[];
    expect(lastCall).toEqual([]);
  });
});
