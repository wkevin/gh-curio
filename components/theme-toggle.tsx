'use client';

/**
 * Dark/light theme toggle button.
 *
 * Persistence model (see `app/layout.tsx` for the FOUC-safe bootstrap):
 *
 *   1. `<head>` runs an inline script *before paint* that decides whether
 *      `<html>` gets the `dark` class. It reads `localStorage[STORAGE_KEY]`
 *      first, falls back to `config.theme`, and `system` defers to
 *      `prefers-color-scheme`. The script can both add AND remove the class
 *      so an explicit user choice in localStorage always wins over the
 *      server-rendered class.
 *
 *   2. This component renders a button that flips that state. The click
 *      handler:
 *        - toggles `dark` on `documentElement.classList`
 *        - writes `'light'` / `'dark'` to `localStorage[STORAGE_KEY]`
 *      We intentionally do NOT persist `'system'` — once the user touches
 *      the toggle, they leave auto mode and pick an explicit value. To go
 *      back to auto they'd need to clear localStorage (out of scope here).
 *
 * Hydration: the server can't know the user's localStorage value, so the
 * initial render uses a deterministic placeholder (a fixed-size, fixed-aria
 * button with the Moon icon). After mount we read the real `dark` state
 * from `documentElement` (which the inline script already set) and flip
 * the icon to Sun if needed. This avoids React's hydration-mismatch
 * warning while keeping the button interactive from the first frame.
 */
import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

/**
 * localStorage key. Shared with the inline bootstrap script in
 * `app/layout.tsx`; keep the strings in sync.
 */
export const THEME_STORAGE_KEY = 'gh-curio-theme';
type StoredTheme = 'light' | 'dark';

export function ThemeToggle() {
  // `mounted` gates the icon swap so SSR output and the first client render
  // produce identical markup (Sun/Moon both produce a stable <svg>, but the
  // *label* and `aria-pressed` change with the state — keeping the first
  // render deterministic avoids a hydration warning).
  const [mounted, setMounted] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setMounted(true);
    setIsDark(document.documentElement.classList.contains('dark'));
  }, []);

  function toggle() {
    const next: StoredTheme = isDark ? 'light' : 'dark';
    setIsDark(!isDark);
    document.documentElement.classList.toggle('dark', !isDark);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // localStorage can throw in private mode / quota-exceeded; the visual
      // toggle already succeeded, we just lose persistence across reloads.
    }
  }

  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      aria-pressed={mounted ? isDark : undefined}
      title={label}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
    >
      {/* Render the Moon icon by default (matches SSR output). After mount,
          if the current state is dark, swap to the Sun icon — which mirrors
          the conventional "icon shows the destination, not the current
          state" mental model. */}
      {mounted && isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
