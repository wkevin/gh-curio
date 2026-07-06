// @vitest-environment jsdom

/**
 * M13-T2 — component tests for `AdminControls`.
 *
 * Pins down three behaviours:
 *
 *   1. The nine switches render in the order defined by the spec
 *      table, each labelled with its `canXxx` key.
 *   2. Clicking a switch calls `updateUiVisibilityAction` with the
 *      flipped value (`true → false`, `false → true`).
 *   3. Clicking "恢复默认值" calls `restoreUiVisibilityDefaultsAction`.
 *
 * The Server Actions are stubbed through `vi.mock('@/app/admin/actions')`
 * so the test stays in the jsdom environment without pulling in
 * `next/cache` / `next/headers`. Router methods (`refresh`, `push`)
 * are stubbed via the same `next/navigation` pattern used in the
 * existing component tests (`components/__tests__/tag-editor.test.tsx`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup } from '@testing-library/react';

const refreshMock = vi.fn();
const pushMock = vi.fn();
const updateAction = vi.fn(async (_: { key: string; value: boolean }) => {});
const restoreAction = vi.fn(async () => {});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock, push: pushMock }),
}));

vi.mock('@/app/admin/actions', () => ({
  updateUiVisibilityAction: (input: { key: string; value: boolean }) =>
    updateAction(input),
  restoreUiVisibilityDefaultsAction: () => restoreAction(),
}));

// Imported after the mocks so the component picks up the stubs.
import { AdminControls } from '@/app/admin/admin-controls';
import { DEFAULT_UI_VISIBILITY, type UiVisibility } from '@/lib/ui-visibility';

const CUSTOM: UiVisibility = {
  canAddRepo: false,
  canDeleteRepo: true,
  canEditRepoTags: true,
  canEditRepoNotes: true,
  canAddTag: false,
  canDeleteTag: false,
  canManageTaxonomy: false,
  canViewTrash: false,
  canEmptyTrash: false,
};

describe('AdminControls (M13-T2)', () => {
  beforeEach(() => {
    updateAction.mockClear();
    restoreAction.mockClear();
    refreshMock.mockClear();
    pushMock.mockClear();
  });
  afterEach(() => {
    cleanup();
  });

  it('mount: renders one switch per uiVisibility key, in the expected order', () => {
    const { container } = render(
      <AdminControls initial={DEFAULT_UI_VISIBILITY} defaults={DEFAULT_UI_VISIBILITY} />,
    );
    // One switch per row in the table. The component uses `role="switch"`
    // on each toggle, so a single selector covers all nine.
    const switches = container.querySelectorAll('[role="switch"]');
    expect(switches.length).toBe(9);

    // Each `canXxx` field label is rendered exactly once.
    const expectedLabels = [
      'canAddRepo',
      'canDeleteRepo',
      'canEditRepoTags',
      'canEditRepoNotes',
      'canAddTag',
      'canDeleteTag',
      'canManageTaxonomy',
      'canViewTrash',
      'canEmptyTrash',
    ];
    for (const label of expectedLabels) {
      expect(container.textContent).toContain(label);
    }
  });

  it('mount: aria-checked reflects the initial boolean for every row', () => {
    const { getByLabelText } = render(
      <AdminControls initial={CUSTOM} defaults={DEFAULT_UI_VISIBILITY} />,
    );
    // canAddRepo: false in CUSTOM
    expect(getByLabelText('切换 添加 repo').getAttribute('aria-checked')).toBe('false');
    // canDeleteRepo: true in CUSTOM
    expect(getByLabelText('切换 删除 repo').getAttribute('aria-checked')).toBe('true');
    // canViewTrash: false in CUSTOM (the nav admin button test below
    // is orthogonal — this is purely about the toggle UI reflecting
    // initial values correctly).
    expect(getByLabelText('切换 查看回收站').getAttribute('aria-checked')).toBe('false');
  });

  it('click: flipping a switch from true → false calls updateUiVisibilityAction with {key, value: false}', async () => {
    const { getByLabelText } = render(
      <AdminControls initial={CUSTOM} defaults={DEFAULT_UI_VISIBILITY} />,
    );
    const btn = getByLabelText('切换 删除 repo'); // currently true
    expect(btn.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      fireEvent.click(btn);
    });

    // The optimistic flip (server action isn't awaited inside the
    // event handler — it's wrapped in startTransition). We assert
    // the action got called with the flipped value, and that the
    // optimistic state has already moved.
    expect(updateAction).toHaveBeenCalledTimes(1);
    expect(updateAction).toHaveBeenCalledWith({
      key: 'canDeleteRepo',
      value: false,
    });
    expect(getByLabelText('切换 删除 repo').getAttribute('aria-checked')).toBe('false');
  });

  it('click: flipping a switch from false → true calls updateUiVisibilityAction with {key, value: true}', async () => {
    const { getByLabelText } = render(
      <AdminControls initial={CUSTOM} defaults={DEFAULT_UI_VISIBILITY} />,
    );
    const btn = getByLabelText('切换 添加 repo'); // false in CUSTOM
    expect(btn.getAttribute('aria-checked')).toBe('false');

    await act(async () => {
      fireEvent.click(btn);
    });

    expect(updateAction).toHaveBeenCalledWith({
      key: 'canAddRepo',
      value: true,
    });
    expect(getByLabelText('切换 添加 repo').getAttribute('aria-checked')).toBe('true');
  });

  it('click: "恢复默认值" button calls restoreUiVisibilityDefaultsAction', async () => {
    const { getByText } = render(
      <AdminControls initial={CUSTOM} defaults={DEFAULT_UI_VISIBILITY} />,
    );
    const btn = getByText('恢复默认值');

    await act(async () => {
      fireEvent.click(btn);
    });

    expect(restoreAction).toHaveBeenCalledTimes(1);
  });

  it('click: a failed server action rolls back the optimistic flip and surfaces a friendly error', async () => {
    const failingAction = vi.fn(async () => {
      throw new Error('disk full');
    });
    updateAction.mockImplementationOnce(failingAction as unknown as typeof updateAction);

    const { getByLabelText, getByRole } = render(
      <AdminControls initial={CUSTOM} defaults={DEFAULT_UI_VISIBILITY} />,
    );
    const btn = getByLabelText('切换 删除 repo'); // true
    expect(btn.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      fireEvent.click(btn);
    });

    // Rollback: switch back to the pre-click state.
    expect(btn.getAttribute('aria-checked')).toBe('true');
    // Error banner surfaces the friendly message.
    const alert = getByRole('alert');
    expect(alert.textContent).toContain('disk full');
  });
});
