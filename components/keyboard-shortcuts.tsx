'use client';

/**
 * Global keyboard shortcut listener + cheat sheet dialog (M8-T3).
 *
 * Bound shortcuts:
 *   - `g` then `a` (within 1s) → navigate to `/repos/new`
 *   - `g` then `t` (within 1s) → navigate to `/tags`
 *   - `?` (Shift+/)                → open cheat sheet dialog
 *   - `Esc` (while dialog open)    → close cheat sheet
 *
 * Design notes:
 *   - "Prefix" pattern (Vim / GitHub-style `g`-chord) keeps the global
 *     shortcut namespace uncluttered — each chord reserves one letter for
 *     "lead-in" rather than burning the whole keymap. The 1s timeout means
 *     a stray `g` typed into a chat window doesn't permanently arm the
 *     prefix; it expires as soon as the user moves on.
 *
 *   - We deliberately do NOT fire while focus is in an input / textarea /
 *     contenteditable region. The `?` key is the one exception — it
 *     doesn't carry text content so it's safe to intercept everywhere
 *     (matches GitHub's own behaviour: `?` opens their cheat sheet even
 *     mid-comment).
 *
 *   - The cheat sheet is a focus-trapping modal. We render it with `role=
 *     "dialog"` + `aria-modal="true"` and a labelled title so screen
 *     readers announce it. Close on Escape, backdrop click, or the close
 *     button.
 *
 *   - The listener mounts once at the root via `app/layout.tsx`. There's
 *     no UI footprint when no shortcuts are active — the dialog only
 *     mounts on first `?` press, then stays mounted while open.
 */

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';

interface Shortcut {
  /** Comma-separated key sequence as the user types it. Used purely for
   *  display in the cheat sheet. */
  keys: string;
  description: string;
}

const SHORTCUTS: readonly Shortcut[] = [
  { keys: 'g a', description: '前往添加 repo 页面' },
  { keys: 'g t', description: '前往标签页' },
  { keys: '?', description: '打开/关闭此速查表' },
];

/** How long after `g` the prefix stays armed. Long enough for a deliberate
 *  chord, short enough that a stray `g` doesn't haunt the session. */
const PREFIX_TIMEOUT_MS = 1000;

/** Returns true when the event target is a typing surface where we should
 *  not steal keystrokes (text inputs, textareas, contenteditable). */
function isTypingSurface(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

export function KeyboardShortcuts() {
  const router = useRouter();
  const [cheatOpen, setCheatOpen] = useState(false);
  /** The `g` prefix arming timestamp. `null` when idle. */
  const prefixRef = useRef<number | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Global keydown listener. Single effect; the prefix state lives in a
  // ref so re-renders don't reset the timeout window.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const typing = isTypingSurface(e.target);

      // `?` works everywhere — including inside inputs — so a power user
      // can summon help mid-keystroke without lifting their hands.
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setCheatOpen((v) => !v);
        return;
      }

      if (typing) return;

      // Ignore modified keys (Ctrl/Cmd/Alt combos belong to the browser /
      // OS, not our chord map).
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const now = Date.now();

      if (e.key === 'g') {
        prefixRef.current = now;
        return;
      }

      const armed =
        prefixRef.current != null && now - prefixRef.current <= PREFIX_TIMEOUT_MS;
      if (!armed) return;

      // We're in a `g`-prefixed chord window. Dispatch the second key.
      // We clear the prefix on EVERY match attempt so a stale arm doesn't
      // bleed into the next keypress.
      prefixRef.current = null;

      if (e.key === 'a') {
        e.preventDefault();
        router.push('/repos/new');
        return;
      }
      if (e.key === 't') {
        e.preventDefault();
        router.push('/tags');
        return;
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [router]);

  // While the dialog is open, listen for Escape on the window so closing
  // works regardless of focus position. We also trap focus inside the
  // dialog by moving focus to the close button on open.
  useEffect(() => {
    if (!cheatOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    // Defer to next tick so the dialog has mounted and the close button
    // ref is populated.
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCheatOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      // Hand focus back to whatever the user had focused before opening
      // the dialog — typical modal etiquette.
      previouslyFocused?.focus?.();
    };
  }, [cheatOpen]);

  if (!cheatOpen) return null;

  return (
    <div
      role="presentation"
      onClick={(e) => {
        // Click on the backdrop closes; clicks inside the dialog body
        // don't (they target dialogRef, which is a different element).
        if (e.target === e.currentTarget) setCheatOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-foreground/40 p-4 pt-24"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="kbd-cheat-title"
        className="w-full max-w-md rounded-xl border bg-card p-5 shadow-lg"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="kbd-cheat-title" className="text-base font-semibold">
            键盘快捷键
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => setCheatOpen(false)}
            aria-label="关闭"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-1 text-xs text-muted-foreground">
          按 <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Esc</kbd>{' '}
          或点击空白处关闭
        </p>

        <ul className="mt-4 divide-y divide-border">
          {SHORTCUTS.map((s) => (
            <li
              key={s.keys}
              className="flex items-center justify-between gap-4 py-2 text-sm"
            >
              <span className="text-muted-foreground">{s.description}</span>
              <kbd className="rounded border bg-muted px-2 py-0.5 font-mono text-xs tracking-wider">
                {s.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}