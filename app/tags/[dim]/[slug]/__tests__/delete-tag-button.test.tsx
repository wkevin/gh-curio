// @vitest-environment jsdom

/**
 * Component tests for `DeleteTagButton` (M6-T3).
 *
 * The button has three states / transitions worth pinning:
 *
 *   1. Mount — renders the trash button labelled "Delete tag" and
 *      passes the tag's `name` into the confirm prompt as a user-
 *      friendly label.
 *
 *   2. Confirm cancel — clicking the button when `window.confirm`
 *      returns false must NOT call `deleteTagAction`, must NOT push
 *      the router, and must NOT enter the pending state.
 *
 *   3. Confirm accept — clicking the button when `window.confirm`
 *      returns true must call `deleteTagAction` with
 *      `{ dimension, slug, cascade: true }`, then `router.push('/tags')`.
 *
 *   4. Server error — when `deleteTagAction` rejects, the error
 *      message is shown inline next to the button (with role="alert")
 *      and the user stays on the page (no navigation).
 *
 * `next/navigation` is mocked for `useRouter`; `next/cache`/`revalidatePath`
 * is not needed because `deleteTagAction` is fully stubbed. We control
 * the action's promise so we can observe the loading / success / error
 * transitions without timers.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, waitFor } from '@testing-library/react';
import type { Dimension } from '@/lib/tag-types';

const { routerPushMock, routerRefreshMock, deleteTagActionMock } = vi.hoisted(() => ({
  routerPushMock: vi.fn(),
  routerRefreshMock: vi.fn(),
  deleteTagActionMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPushMock, refresh: routerRefreshMock }),
}));

vi.mock('@/server/actions/tags', () => ({
  deleteTagAction: (...args: unknown[]) => deleteTagActionMock(...args),
}));

import { DeleteTagButton } from '../delete-tag-button';

const dimension: Dimension = 'shape';

function renderButton(name = 'CLI') {
  return render(
    <DeleteTagButton dimension={dimension} slug="cli" name={name} />,
  );
}

describe('DeleteTagButton (M6-T3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    // Restore the confirm mock in case a test overrode it.
    vi.restoreAllMocks();
  });

  it('mount: renders a "Delete tag" button', () => {
    const { getByRole } = renderButton();
    const btn = getByRole('button', { name: /Delete tag/ });
    expect(btn).toBeTruthy();
    // Default state — not pending, so the spinner should NOT be in the DOM.
    expect(btn.hasAttribute('disabled')).toBe(false);
  });

  it('confirm: cancel — does not call deleteTagAction and does not navigate', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { getByRole } = renderButton();

    await act(async () => {
      fireEvent.click(getByRole('button', { name: /Delete tag/ }));
    });

    // The prompt must include the human-readable tag name so the user
    // knows what they're about to delete.
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    const promptText = confirmSpy.mock.calls[0][0] as string;
    expect(promptText).toContain('CLI');
    expect(promptText).toContain('shape:cli');

    expect(deleteTagActionMock).not.toHaveBeenCalled();
    expect(routerPushMock).not.toHaveBeenCalled();
  });

  it('confirm: accept — calls deleteTagAction with cascade:true and routes to /tags', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    // A controllable promise so we can step through the transition.
    let resolveAction!: () => void;
    deleteTagActionMock.mockImplementation(
      () => new Promise<void>((resolve) => {
        resolveAction = resolve;
      }),
    );

    const { getByRole } = renderButton('CLI');

    await act(async () => {
      fireEvent.click(getByRole('button', { name: /Delete tag/ }));
    });

    // Action was invoked with the right payload — cascade is mandatory
    // so a typo here would silently leave dangling references in repos.
    expect(deleteTagActionMock).toHaveBeenCalledTimes(1);
    expect(deleteTagActionMock).toHaveBeenCalledWith({
      dimension,
      slug: 'cli',
      cascade: true,
    });

    // While the action is pending the button must be disabled so the
    // user can't double-click and fire a second deletion mid-flight.
    await waitFor(() => {
      expect(
        (getByRole('button', { name: /Delete tag/ }) as HTMLButtonElement).disabled,
      ).toBe(true);
    });

    // Resolve the action → router should push to /tags.
    await act(async () => {
      resolveAction();
    });

    expect(routerPushMock).toHaveBeenCalledWith('/tags');
  });

  it('error: when deleteTagAction rejects, the error message is shown and navigation does not happen', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    deleteTagActionMock.mockRejectedValue(new Error('disk full'));

    const { getByRole, getByRole: role } = renderButton('CLI');

    await act(async () => {
      fireEvent.click(getByRole('button', { name: /Delete tag/ }));
    });

    // Wait for the inline error to appear (role="alert", per the
    // component's accessibility markup).
    const alert = await waitFor(() =>
      role('alert'),
    );
    expect(alert.textContent).toBe('disk full');

    // No navigation on failure — the user must stay on the page so
    // they can read the error and try again.
    expect(routerPushMock).not.toHaveBeenCalled();

    // After the failure the button is re-enabled so a Retry-style
    // flow is possible (the user can click again).
    await waitFor(() => {
      expect(
        (getByRole('button', { name: /Delete tag/ }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
  });
});
