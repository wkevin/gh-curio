// @vitest-environment jsdom

/**
 * Component tests for `ThemeToggle` (M8-T2).
 *
 * Pins down the three behaviours that are easy to break in a refactor:
 *
 *   1. The button reflects the LIVE `documentElement.dark` state — i.e. the
 *      state the inline bootstrap in `app/layout.tsx` has already set
 *      before hydration runs. If the bootstrap added `dark`, the toggle
 *      should show the Sun icon ("switch to light"); if not, the Moon
 *      icon ("switch to dark").
 *
 *   2. Clicking the button both toggles `<html>.classList` AND writes
 *      `'light'` / `'dark'` to `localStorage` — those are the two writes
 *      the FOUC-safe bootstrap depends on for the next paint.
 *
 *   3. The click handler is robust against `localStorage.setItem` throwing
 *      (Safari private mode, quota exceeded). The class toggle must still
 *      succeed; we just lose persistence across reloads.
 *
 * Note on `render()` semantics: @testing-library/react flushes effects
 * inside `act()`, so by the time `render()` returns the post-mount state
 * (mounted=true, isDark reflects the live DOM) is already in place. The
 * tests below assert against that post-mount state, not the pre-effect
 * initial render — the latter is a transient frame the user never sees.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { ThemeToggle, THEME_STORAGE_KEY } from '../theme-toggle';

describe('ThemeToggle (M8-T2)', () => {
  beforeEach(() => {
    // Each test starts from a known clean slate: no `dark` class, no
    // leftover localStorage value from a prior test. The toggle reads
    // `documentElement` on mount, so resetting it here is essential.
    document.documentElement.classList.remove('dark');
    try {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // jsdom should never throw here, but the toggle itself is defensive
      // about it; mirror that posture in the test setup.
    }
  });

  afterEach(() => {
    cleanup();
  });

  it('mount: shows the Moon icon and "Switch to dark mode" label when not in dark mode', () => {
    // No `dark` class on <html> (clean beforeEach), so the live state is
    // light. After the mount effect runs, the toggle should still read
    // "Switch to dark mode" — the Moon icon advertises the destination.
    const { getByRole, queryByText } = render(<ThemeToggle />);
    expect(getByRole('button', { name: 'Switch to dark mode' })).toBeTruthy();
    expect(queryByText('Switch to light mode')).toBeNull();
  });

  it('mount: shows the Sun icon and "Switch to light mode" label when already in dark mode', () => {
    // Simulate the inline bootstrap having set the `dark` class before
    // hydration (the realistic cold-load case after a user picked dark
    // and reloads). The toggle's mount effect picks this up.
    document.documentElement.classList.add('dark');

    const { getByRole, queryByText } = render(<ThemeToggle />);
    expect(getByRole('button', { name: 'Switch to light mode' })).toBeTruthy();
    expect(queryByText('Switch to dark mode')).toBeNull();
  });

  it('click: toggles documentElement.classList.dark and writes the new value to localStorage', () => {
    // Start clean (no class, no localStorage) — same as a first-visit
    // user with no prior preference.
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();

    const { getByRole } = render(<ThemeToggle />);

    // First click — flip to dark. Both the class and the storage value
    // must land in sync so the next paint's inline bootstrap reads the
    // same value the user just chose.
    act(() => {
      fireEvent.click(getByRole('button', { name: 'Switch to dark mode' }));
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(getByRole('button', { name: 'Switch to light mode' })).toBeTruthy();

    // Second click — round-trip back to light. Storage tracks again so
    // an explicit light choice persists across reloads even if the
    // server-rendered class would otherwise be dark.
    act(() => {
      fireEvent.click(getByRole('button', { name: 'Switch to light mode' }));
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(getByRole('button', { name: 'Switch to dark mode' })).toBeTruthy();
  });

  it('click: does not throw when localStorage.setItem throws (private mode / quota)', () => {
    // Some browsers (Safari private mode, full-quota iframes) make
    // setItem throw. The visual toggle must still succeed; we just lose
    // persistence across reloads.
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('quota exceeded');
      });

    const { getByRole } = render(<ThemeToggle />);

    act(() => {
      fireEvent.click(getByRole('button', { name: 'Switch to dark mode' }));
    });

    // The class still flipped — the user sees the change immediately —
    // and the mock confirmed `setItem` was actually called (i.e. the
    // error path is exercised, not silently skipped).
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'dark');

    setItem.mockRestore();
  });
});
