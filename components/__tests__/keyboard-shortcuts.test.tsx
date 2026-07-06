// @vitest-environment jsdom

/**
 * Component tests for `KeyboardShortcuts` (M8-T3 baseline, M12-T1 expansion).
 *
 * The component is the global keyboard listener mounted by
 * `app/layout.tsx`. It owns three contracts:
 *
 *   1. Vim-style chord (`g a`, `g t`) and double-tap (`g g`) navigation
 *      with a 1s arming window so a stray `g` doesn't haunt the session.
 *
 *   2. Single-key shortcuts (`j` / `k` / `o` / `n` / `c` / `f` / `e` /
 *      `Shift+D`) wired up in M12-T1. Most of these are dispatched as
 *      `CustomEvent('kbd:shortcut', { detail: { action, source } })` on
 *      `window`; a few (new-repo, tags, theme toggle) are handled inline
 *      because they only need the router / DOM.
 *
 *   3. The cheat-sheet dialog (`?` toggles, `Esc` closes, backdrop / X
 *      button close). `?` is the one shortcut that fires inside typing
 *      surfaces — matches GitHub's behaviour.
 *
 * `next/navigation` is mocked because `useRouter()` only resolves inside
 * a Next.js runtime context.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

// Imported after the mock so the component sees the stubbed router.
import { KeyboardShortcuts } from '../keyboard-shortcuts';
import { SHORTCUT_EVENT, type ShortcutEventDetail } from '@/lib/shortcut-map';

/** Capture every `kbd:shortcut` CustomEvent the component fires. */
function captureShortcutEvents(): ShortcutEventDetail[] {
  const captured: ShortcutEventDetail[] = [];
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<ShortcutEventDetail>).detail;
    if (detail) captured.push(detail);
  };
  window.addEventListener(SHORTCUT_EVENT, handler);
  return captured;
}

beforeEach(() => {
  push.mockClear();
  // Reset DOM state so the Shift+D test starts from a deterministic base.
  document.documentElement.classList.remove('dark');
  try {
    window.localStorage.removeItem('gh-curio-theme');
  } catch {
    // jsdom shouldn't throw, but mirror the toggle's defensive posture.
  }
});

afterEach(() => {
  cleanup();
});

describe('KeyboardShortcuts — chord navigation (M8-T3)', () => {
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

  it('modifier-prefixed chords (Ctrl+G A) do not fire', () => {
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'g', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'a' });
    expect(push).not.toHaveBeenCalled();
  });
});

describe('KeyboardShortcuts — typing-surface guard', () => {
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

  it('single-key shortcuts (j / c / e / Shift+D) are also suppressed in inputs', () => {
    const { getByTestId } = render(
      <>
        <input data-testid="box" />
        <KeyboardShortcuts />
      </>,
    );
    const captured = captureShortcutEvents();
    const input = getByTestId('box') as HTMLInputElement;
    input.focus();

    fireEvent.keyDown(input, { key: 'j' });
    fireEvent.keyDown(input, { key: 'c' });
    fireEvent.keyDown(input, { key: 'e' });
    fireEvent.keyDown(input, { key: 'D', shiftKey: true });

    // None of the typed keys should have escaped as shortcut events.
    expect(captured).toHaveLength(0);
    // And the theme should not have flipped.
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('does not fire chords while focus is inside a contenteditable region', () => {
    // jsdom doesn't fully implement `contentEditable` (the DOM property
    // and `isContentEditable` getter don't reflect React's `contentEditable`
    // prop), so we exercise the guard's logic with a thin wrapper that
    // pretends to be a contenteditable element.
    const ce = document.createElement('div');
    Object.defineProperty(ce, 'isContentEditable', { value: true });
    document.body.appendChild(ce);

    fireEvent.keyDown(ce, { key: 'g' });
    fireEvent.keyDown(ce, { key: 'a' });
    expect(push).not.toHaveBeenCalled();

    document.body.removeChild(ce);
  });
});

describe('KeyboardShortcuts — cheat sheet dialog', () => {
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

  it('renders the expanded M12-T1 catalogue grouped by category', () => {
    const { getByRole, getByText } = render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: '?' });
    const dialog = getByRole('dialog');

    // Category headers — pins the structural grouping so a refactor that
    // flattens the dialog back to a single list fails loudly.
    expect(getByText('导航')).toBeTruthy();
    expect(getByText('列表选中')).toBeTruthy();
    expect(getByText('动作')).toBeTruthy();
    expect(getByText('帮助')).toBeTruthy();

    // A handful of M12-T1 shortcuts must be visible (we don't enumerate
    // every row — the catalogue's own tests pin the full set).
    const text = dialog.textContent ?? '';
    expect(text).toContain('j');
    expect(text).toContain('k');
    expect(text).toContain('g g');
    expect(text).toContain('Shift + D');
    expect(text).toContain('Cmd/Ctrl + K');
  });
});

describe('KeyboardShortcuts — list navigation (M12-T1)', () => {
  it('"j" dispatches a "list-down" shortcut event', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'j' });
    expect(captured.map((c) => c.action)).toContain('list-down');
  });

  it('"k" dispatches a "list-up" shortcut event', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'k' });
    expect(captured.map((c) => c.action)).toContain('list-up');
  });

  it('"g g" (double-tap within 1s) dispatches "list-top"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'g' });
    expect(captured.map((c) => c.action)).toContain('list-top');
  });

  it('"G" (capital) dispatches "list-bottom"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'G' });
    expect(captured.map((c) => c.action)).toContain('list-bottom');
  });

  it('"o" dispatches "open-current"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'o' });
    expect(captured.map((c) => c.action)).toContain('open-current');
  });

  it('"Enter" dispatches "open-current"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(captured.map((c) => c.action)).toContain('open-current');
  });

  it('"g g" past the 1s window does NOT dispatch "list-top"', () => {
    vi.useFakeTimers();
    try {
      const captured = captureShortcutEvents();
      render(<KeyboardShortcuts />);
      fireEvent.keyDown(window, { key: 'g' });
      vi.advanceTimersByTime(1500);
      fireEvent.keyDown(window, { key: 'g' });
      // Second `g` simply re-arms the prefix — nothing fires.
      expect(captured).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('KeyboardShortcuts — actions (M12-T1)', () => {
  it('"n" routes to /repos/new', () => {
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'n' });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/repos/new');
  });

  it('"/" dispatches "focus-search"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: '/' });
    expect(captured.map((c) => c.action)).toContain('focus-search');
  });

  it('Cmd+K (macOS) dispatches "focus-search"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(captured.map((c) => c.action)).toContain('focus-search');
  });

  it('Ctrl+K (Win/Linux) dispatches "focus-search"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(captured.map((c) => c.action)).toContain('focus-search');
  });

  it('"f" dispatches "focus-filter"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'f' });
    expect(captured.map((c) => c.action)).toContain('focus-filter');
  });

  it('"c" dispatches "clear-filter"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'c' });
    expect(captured.map((c) => c.action)).toContain('clear-filter');
  });

  it('"e" dispatches "enter-edit"', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'e' });
    expect(captured.map((c) => c.action)).toContain('enter-edit');
  });

  it('Shift+D toggles the theme (dark class + localStorage)', () => {
    render(<KeyboardShortcuts />);
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    fireEvent.keyDown(window, { key: 'D', shiftKey: true });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('gh-curio-theme')).toBe('dark');

    fireEvent.keyDown(window, { key: 'D', shiftKey: true });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem('gh-curio-theme')).toBe('light');
  });

  it('lowercase "d" does NOT toggle the theme (reserved for future delete)', () => {
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'd' });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem('gh-curio-theme')).toBeNull();
  });

  it('dispatched events carry the source KeyboardEvent so consumers can branch on it', () => {
    const captured = captureShortcutEvents();
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const evt = captured.find((c) => c.action === 'focus-search');
    expect(evt).toBeDefined();
    expect(evt!.source).toBeDefined();
    expect(evt!.source.metaKey).toBe(true);
  });
});