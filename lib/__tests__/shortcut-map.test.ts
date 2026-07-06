/**
 * Pure-data tests for the global shortcut catalogue (M12-T1).
 *
 * The catalogue is the source of truth for the cheat-sheet dialog and for
 * the dispatched `CustomEvent.action` strings. Pinning it down here means:
 *
 *   - a typo in a key label shows up as a test failure, not as a silent
 *     rendering regression in the dialog,
 *   - the documented action names (`focus-search`, `list-down`, …) stay
 *     stable across refactors, so consumers can keep their switch arms,
 *   - the expected `allowInTypingSurface` exceptions stay aligned with the
 *     "`?` works everywhere" contract (M8-T3 + M12-T1).
 */
import { describe, it, expect } from 'vitest';
import {
  SHORTCUTS,
  SHORTCUT_CATEGORIES,
  SHORTCUT_EVENT,
  shortcutByAction,
  type ShortcutAction,
} from '../shortcut-map';

describe('shortcut-map', () => {
  it('catalogue is non-empty and every entry has the required fields', () => {
    expect(SHORTCUTS.length).toBeGreaterThan(0);
    for (const s of SHORTCUTS) {
      expect(s.keys).toBeTruthy();
      expect(s.description).toBeTruthy();
      expect(s.action).toBeTruthy();
      expect(['navigation', 'list', 'actions', 'help']).toContain(s.category);
    }
  });

  it('exposes the documented action names used by the rest of the app', () => {
    // These names are the wire-protocol between KeyboardShortcuts and its
    // consumers (RepoExplorer, TagFilterBar, NoteEditor, …). Renaming any
    // of them silently breaks the listeners.
    const required: ShortcutAction[] = [
      'navigate-new-repo',
      'navigate-tags',
      'list-down',
      'list-up',
      'list-top',
      'list-bottom',
      'open-current',
      'focus-search',
      'focus-filter',
      'clear-filter',
      'toggle-theme',
      'enter-edit',
      'show-cheatsheet',
    ];
    const present = new Set(SHORTCUTS.map((s) => s.action));
    for (const r of required) expect(present.has(r)).toBe(true);
  });

  it('only the cheat-sheet shortcut bypasses the typing-surface guard', () => {
    const allowList = SHORTCUTS.filter((s) => s.allowInTypingSurface);
    expect(allowList).toHaveLength(1);
    expect(allowList[0].action).toBe('show-cheatsheet');
  });

  it('"navigate-new-repo" is reachable via both the chord (g a) and the bare key (n)', () => {
    // The task description allows either — we offer both for users with
    // different muscle memory (Vim-style chord vs. Gmail-style bare key).
    const matches = SHORTCUTS.filter((s) => s.action === 'navigate-new-repo');
    expect(matches.length).toBeGreaterThanOrEqual(2);
    const keys = matches.map((s) => s.keys).sort();
    expect(keys).toContain('g a');
    expect(keys).toContain('n');
  });

  it('uses a stable event name so consumers can wire their listeners', () => {
    // The constant is exported for the same reason the action names are —
    // a typo in one consumer shouldn't get past typecheck.
    expect(SHORTCUT_EVENT).toBe('kbd:shortcut');
  });

  it('shortcutByAction returns the matching entry, or undefined for unknown actions', () => {
    const hit = shortcutByAction('focus-search');
    expect(hit).toBeDefined();
    expect(hit!.action).toBe('focus-search');

    // Cast to bypass the union type — we're testing the lookup's failure
    // path explicitly with a bogus action name.
    const miss = shortcutByAction('not-a-real-action' as unknown as ShortcutAction);
    expect(miss).toBeUndefined();
  });

  it('every category referenced by a shortcut is also listed in SHORTCUT_CATEGORIES', () => {
    const declared = new Set(SHORTCUT_CATEGORIES.map((c) => c.id));
    for (const s of SHORTCUTS) expect(declared.has(s.category)).toBe(true);
  });

  it('categories are listed in cheat-sheet display order', () => {
    // The cheat-sheet renders categories top-down; if the order drifts,
    // the visual grouping breaks. Pin the intended sequence.
    expect(SHORTCUT_CATEGORIES.map((c) => c.id)).toEqual([
      'navigation',
      'list',
      'actions',
      'help',
    ]);
  });

  it('"focus-search" maps to two surfaces (slash key and command palette)', () => {
    // Cmd/Ctrl + K is the conventional "command palette" chord. The app
    // doesn't have a separate palette UI yet, so we wire both keys to the
    // same `focus-search` action — when a real palette is added later, it
    // can branch on the source event.
    const matches = SHORTCUTS.filter((s) => s.action === 'focus-search');
    expect(matches.length).toBe(2);
    expect(matches.map((s) => s.keys).sort()).toEqual(['/', 'Cmd/Ctrl + K']);
  });
});