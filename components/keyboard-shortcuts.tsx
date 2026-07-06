'use client';

/**
 * Global keyboard shortcut listener + cheat sheet dialog.
 *
 * Originally landed in M8-T3 (the `g a` / `g t` / `?` trio). Expanded in
 * M12-T1 to cover the day-to-day actions a power user expects:
 *
 *   Navigation (g-prefix chords):
 *     g a       → router.push('/repos/new')
 *     g t       → router.push('/tags')
 *
 *   List navigation (consumed by RepoListTable / RepoExplorer):
 *     j / k     → move selected row down / up
 *     g g       → jump to top of list
 *     G         → jump to bottom of list
 *     o / Enter → open currently selected row
 *
 *   Actions (consumed by the relevant component):
 *     n         → router.push('/repos/new') (bare-key alias for `g a`)
 *     /         → focus the repo explorer search input
 *     Cmd/Ctrl+K → same as `/` (command-palette placeholder)
 *     f         → focus the tag-filter sidebar input
 *     c         → clear all tag filters
 *     Shift+D   → toggle light/dark theme (avoids the bare `d` key which
 *                 we reserve for a future "delete repo" affordance)
 *     e         → focus the note-editor textarea (only meaningful on the
 *                 repo detail page; silently no-ops elsewhere)
 *
 *   Help:
 *     ?         → toggle the cheat sheet dialog (works even inside
 *                 typing surfaces — matches GitHub's behaviour).
 *     Esc       → close the cheat sheet dialog while it's open.
 *
 * Wiring model
 * ------------
 * Cross-component actions fire a `CustomEvent('kbd:shortcut', { detail:
 * { action, source } })` on `window`. Consumers (RepoListTable, TagFilterBar,
 * NoteEditor, …) subscribe via `addEventListener('kbd:shortcut', …)` and
 * switch on `e.detail.action`. This keeps `KeyboardShortcuts` ignorant of
 * the DOM it's controlling — there's no list selection state to lift, no
 * input refs to thread through context. The catalogue itself lives in
 * `lib/shortcut-map.ts` so the cheat-sheet content and the wire-protocol
 * are pinned by a single set of unit tests.
 *
 * Design notes
 * ------------
 *   - "Prefix" pattern (Vim / GitHub-style `g`-chord) keeps the global
 *     shortcut namespace uncluttered — each chord reserves one letter for
 *     "lead-in" rather than burning the whole keymap. The 1s timeout means
 *     a stray `g` typed into a chat window doesn't permanently arm the
 *     prefix; it expires as soon as the user moves on.
 *
 *   - We deliberately do NOT fire global shortcuts while focus is in an
 *     input / textarea / contenteditable region. The `?` key is the one
 *     exception — it doesn't carry text content so it's safe to intercept
 *     everywhere. Modified chords (Ctrl/Cmd/Alt combos) are also skipped;
 *     they belong to the browser / OS, not our keymap (with the exception
 *     of `Cmd/Ctrl + K`, which we explicitly handle as `focus-search`).
 *
 *   - The cheat sheet is a focus-trapping modal. We render it with
 *     `role="dialog"` + `aria-modal="true"` and a labelled title so screen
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
import {
  SHORTCUTS,
  SHORTCUT_CATEGORIES,
  SHORTCUT_EVENT,
  type ShortcutAction,
  type ShortcutEventDetail,
} from '@/lib/shortcut-map';

/** How long after `g` the prefix stays armed. Long enough for a deliberate
 *  chord, short enough that a stray `g` doesn't haunt the session. */
const PREFIX_TIMEOUT_MS = 1000;

/** localStorage key shared with `components/theme-toggle.tsx`. */
const THEME_STORAGE_KEY = 'gh-curio-theme';

/** Returns true when the event target is a typing surface where we should
 *  not steal keystrokes (text inputs, textareas, contenteditable, select). */
function isTypingSurface(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

/** Dispatch a `kbd:shortcut` CustomEvent on window. Consumers (listeners
 *  installed by the relevant components) pick it up and react. */
function fireShortcut(action: ShortcutAction, source: KeyboardEvent): void {
  const detail: ShortcutEventDetail = { action, source };
  window.dispatchEvent(new CustomEvent<ShortcutEventDetail>(SHORTCUT_EVENT, { detail }));
}

/** Toggle the light/dark theme. Mirrors the click handler in
 *  `components/theme-toggle.tsx` so the keyboard shortcut produces the
 *  exact same DOM + localStorage side effects. */
function toggleTheme(): void {
  const html = document.documentElement;
  const nextDark = !html.classList.contains('dark');
  html.classList.toggle('dark', nextDark);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, nextDark ? 'dark' : 'light');
  } catch {
    // localStorage can throw in private mode / quota-exceeded; the visual
    // toggle already succeeded, we just lose persistence across reloads.
  }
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

      // Inside a typing surface, Escape blurs the active input so the user
      // can immediately use single-key shortcuts (j/k/n/f/…) without
      // having to click out first. Browser default behaviour already blurs
      // on Escape in some contexts, but explicitly calling `blur()` keeps
      // it consistent across `<input>`, `<textarea>`, and
      // `contenteditable` targets.
      if (typing && e.key === 'Escape') {
        e.preventDefault();
        const t = e.target as HTMLElement | null;
        t?.blur?.();
        return;
      }

      if (typing) return;

      const now = Date.now();

      // Cmd/Ctrl + K — the conventional "command palette" chord. Handled
      // BEFORE the blanket modifier guard below so the OS-level modifier
      // doesn't drop it; we don't ship a real palette yet, so it dispatches
      // the same `focus-search` action as `/`.
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        fireShortcut('focus-search', e);
        return;
      }

      // Ignore any other modified keys (Ctrl/Cmd/Alt combos belong to the
      // browser / OS, not our chord map). Done after the `?` and Cmd+K
      // checks above so those still work; done before arming any chord so
      // a stray Ctrl+G can't pollute the prefix state.
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // ── g-prefix chord detection ────────────────────────────────────
      // Two distinct cases:
      //   1. Bare `g` with no prefix armed → start the 1s window.
      //   2. `g` with the prefix already armed → "g g" → list-top. This
      //      is the only double-tap we accept; the user has to be
      //      deliberate (both presses within 1s).
      // Either way, `g` is consumed (we `return` after handling it) so a
      // stray `g` can't bleed into the next non-chorded key.
      if (e.key === 'g') {
        const armed =
          prefixRef.current != null && now - prefixRef.current <= PREFIX_TIMEOUT_MS;
        prefixRef.current = now;
        if (armed) {
          prefixRef.current = null;
          e.preventDefault();
          fireShortcut('list-top', e);
        }
        return;
      }

      const armed =
        prefixRef.current != null && now - prefixRef.current <= PREFIX_TIMEOUT_MS;
      if (!armed) {
        // Not in a chord window — fall through to the single-key handlers.
        prefixRef.current = null;
      } else {
        // We're in a `g`-prefixed chord window. Dispatch the second key
        // and clear the prefix whether or not we recognise it, so a stale
        // arm doesn't bleed into the next keypress.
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
        return;
      }

      // ── Single-key handlers ────────────────────────────────────────
      // We deliberately do NOT swallow unmodified key combos here — the
      // browser uses many of them for accessibility / scroll. We only
      // intercept the keys the catalogue actually owns.
      //
      // Shift+D is handled by checking `e.shiftKey && key === 'D'` (upper
      // case) because that's what `Shift + d` produces; lowercase 'd'
      // passes through so it stays available for a future "delete" action.
      if (e.key === 'n') {
        e.preventDefault();
        router.push('/repos/new');
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        fireShortcut('focus-search', e);
        return;
      }
      if (e.key === 'f') {
        e.preventDefault();
        fireShortcut('focus-filter', e);
        return;
      }
      if (e.key === 'c') {
        e.preventDefault();
        fireShortcut('clear-filter', e);
        return;
      }
      if (e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        e.preventDefault();
        toggleTheme();
        return;
      }
      if (e.key === 'j') {
        e.preventDefault();
        fireShortcut('list-down', e);
        return;
      }
      if (e.key === 'k') {
        e.preventDefault();
        fireShortcut('list-up', e);
        return;
      }
      if (e.key === 'G') {
        // Plain capital G — same chord as Vim / less / GitHub.
        e.preventDefault();
        fireShortcut('list-bottom', e);
        return;
      }
      if (e.key === 'o') {
        e.preventDefault();
        fireShortcut('open-current', e);
        return;
      }
      // Plain `Enter` (no modifiers, no chord) opens the currently
      // selected row — matches GitHub's repo list behaviour and gives
      // users a discoverable path beyond the Vim-style `o`. We DON'T
      // intercept Enter inside form controls (typing-surface guard above
      // already covers that); on the list page Enter would otherwise
      // activate a focused row's link, which is exactly what we want.
      if (e.key === 'Enter') {
        e.preventDefault();
        fireShortcut('open-current', e);
        return;
      }
      if (e.key === 'e') {
        e.preventDefault();
        fireShortcut('enter-edit', e);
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

  // Group shortcuts by category for the cheat-sheet sections. We iterate
  // the canonical category list so the order matches `SHORTCUT_CATEGORIES`
  // even if entries are added later in a non-sequential order.
  const grouped = SHORTCUT_CATEGORIES.map((c) => ({
    ...c,
    items: SHORTCUTS.filter((s) => s.category === c.id),
  }));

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
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-1 text-xs text-muted-foreground">
          按 <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Esc</kbd>{' '}
          或点击空白处关闭
        </p>

        <p className="mt-2 text-[11px] text-muted-foreground/80">
          macOS 使用 <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">⌘</kbd>，其他平台使用{' '}
          <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Ctrl</kbd>；输入框中按键不会被拦截（<kbd className="rounded border bg-muted px-1 font-mono text-[10px]">?</kbd> 除外）。
        </p>

        <div className="mt-4 space-y-4">
          {grouped.map((group) => (
            <section key={group.id}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {group.label}
              </h3>
              <ul className="mt-1.5 divide-y divide-border">
                {group.items.map((s) => (
                  <li
                    key={`${s.category}-${s.keys}`}
                    className="flex items-center justify-between gap-4 py-1.5 text-sm"
                  >
                    <span className="text-muted-foreground">{s.description}</span>
                    <kbd className="shrink-0 rounded border bg-muted px-2 py-0.5 font-mono text-xs tracking-wider">
                      {s.keys}
                    </kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}