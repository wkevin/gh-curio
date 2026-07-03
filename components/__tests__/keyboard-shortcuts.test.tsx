// @vitest-environment jsdom

/**
 * Component tests for `KeyboardShortcuts` (M8-T3).
 *
 * Pins down the four behaviours that are easy to break in a refactor:
 *
 *   1. The chord `g` then `a` navigates to `/repos/new`; `g` then `t`
 *      navigates to `/tags`. The prefix must expire after the 1s window
 *      so a stale `g` from an earlier keystroke doesn't haunt the session.
 *
 *   2. While focus is inside an `<input>` / `<textarea>` / contenteditable,
 *      the chord listener must NOT fire — otherwise typing "g a" in a note
 *      would steal the keystrokes and jump the page.
 *
 *   3. The `?` key works regardless of focus position (matches GitHub's
 *      own behaviour), and toggles the cheat-sheet dialog.
 *
 *   4. While the dialog is open, Escape closes it.
 *
 * `next/navigation` is mocked because `useRouter()` only resolves inside
 * a Next.js runtime context.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

// Imported after the mock so the component sees the stubbed router.
import { KeyboardShortcuts } from '../keyboard-shortcuts';

afterEach(() => {
  cleanup();
  push.mockClear();
});

describe('KeyboardShortcuts (M8-T3)', () => {
  it('"g a" navigates to /repos/new', () => {
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'a' });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/repos/new');
  });

  it('"g t" navigates to /tags', () => {
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 't' });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/tags');
  });

  it('a stale "g" prefix expires after the timeout window', () => {
    vi.useFakeTimers();
    try {
      render(<KeyboardShortcuts />);
      fireEvent.keyDown(window, { key: 'g' });
      // Cross the 1s arming window — the next key must NOT trigger a chord.
      vi.advanceTimersByTime(1500);
      fireEvent.keyDown(window, { key: 'a' });
      expect(push).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not fire chords while focus is inside an <input>', () => {
    const { getByTestId } = render(
      <>
        <input data-testid="box" />
        <KeyboardShortcuts />
      </>,
    );
    const input = getByTestId('box') as HTMLInputElement;
    input.focus();
    fireEvent.keyDown(input, { key: 'g' });
    fireEvent.keyDown(input, { key: 'a' });
    expect(push).not.toHaveBeenCalled();
  });

  it('does not fire chords while focus is inside a <textarea>', () => {
    const { getByTestId } = render(
      <>
        <textarea data-testid="ta" />
        <KeyboardShortcuts />
      </>,
    );
    const ta = getByTestId('ta') as HTMLTextAreaElement;
    ta.focus();
    fireEvent.keyDown(ta, { key: 'g' });
    fireEvent.keyDown(ta, { key: 't' });
    expect(push).not.toHaveBeenCalled();
  });

  it('"?" opens the cheat sheet dialog even from inside an input', () => {
    const { getByTestId, getByRole, queryByRole } = render(
      <>
        <input data-testid="box" />
        <KeyboardShortcuts />
      </>,
    );
    // Closed initially.
    expect(queryByRole('dialog')).toBeNull();

    const input = getByTestId('box') as HTMLInputElement;
    input.focus();
    fireEvent.keyDown(input, { key: '?' });

    // Dialog is now mounted and labelled.
    expect(getByRole('dialog')).toBeTruthy();
    expect(getByRole('dialog').getAttribute('aria-modal')).toBe('true');
  });

  it('Escape closes the cheat sheet dialog', () => {
    const { getByRole, queryByRole } = render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: '?' });
    expect(getByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(queryByRole('dialog')).toBeNull();
  });

  it('clicking the backdrop closes the cheat sheet dialog', () => {
    const { getByRole, queryByRole } = render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: '?' });
    const dialog = getByRole('dialog');
    // The presentation wrapper is the dialog's parent. Fire a click on it
    // directly — the handler only closes when target === currentTarget.
    const backdrop = dialog.parentElement as HTMLElement;
    fireEvent.click(backdrop);
    expect(queryByRole('dialog')).toBeNull();
  });

  it('clicking the close button closes the cheat sheet dialog', () => {
    const { getByRole, queryByRole, getByLabelText } = render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: '?' });
    expect(getByRole('dialog')).toBeTruthy();

    fireEvent.click(getByLabelText('关闭'));
    expect(queryByRole('dialog')).toBeNull();
  });

  it('"?" toggles: pressing it twice closes the dialog', () => {
    const { getByRole, queryByRole, getByTestId } = render(
      <>
        <input data-testid="box" />
        <KeyboardShortcuts />
      </>,
    );
    const input = getByTestId('box') as HTMLInputElement;
    input.focus();

    fireEvent.keyDown(input, { key: '?' });
    expect(getByRole('dialog')).toBeTruthy();

    // Dialog is now mounted, but focus has been moved to the close button
    // by the open effect. Dispatch ? on the dialog wrapper directly to
    // mirror a keyboard event hitting the document.
    fireEvent.keyDown(window, { key: '?' });
    expect(queryByRole('dialog')).toBeNull();
  });

  it('modifier-prefixed chords (Ctrl+G A) do not fire', () => {
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'g', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'a' });
    expect(push).not.toHaveBeenCalled();
  });
});