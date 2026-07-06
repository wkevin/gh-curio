/**
 * Canonical shortcut map for the global keyboard handler (M12-T1).
 *
 * Pure data — no React, no DOM, no router. Consumed by:
 *
 *   - `components/keyboard-shortcuts.tsx` — dispatches `CustomEvent`s for
 *     cross-component actions, invokes router pushes for navigation, and
 *     renders the cheat-sheet dialog.
 *   - `lib/__tests__/shortcut-map.test.ts` — pins down the catalogue so a
 *     refactor can't silently drop or rename a shortcut.
 *
 * Design notes:
 *
 *   - The `keys` string is the user-visible label in the cheat sheet
 *     (`"Cmd/Ctrl + K"`, `"g g"`, `"Shift + D"`). It is purely cosmetic.
 *
 *   - The `action` field is the stable name. It's also the `detail.action`
 *     on the `kbd:shortcut` `CustomEvent` fired on `window`. Consumers
 *     subscribe via `addEventListener('kbd:shortcut', handler)` and switch
 *     on `e.detail.action`.
 *
 *   - `allowInTypingSurface` is reserved for the cheat sheet itself so a
 *     power user can summon help mid-keystroke without lifting their hands
 *     off the keyboard (matches GitHub's own behaviour). All other
 *     shortcuts are suppressed while focus is inside an input / textarea /
 *     contenteditable region.
 *
 *   - `Esc` is intentionally NOT listed — it has special "close the
 *     cheat sheet" semantics while the dialog is open and isn't part of
 *     the discoverable catalogue.
 */

/** Stable action name. Other components dispatch handlers switch on this. */
export type ShortcutAction =
  | 'navigate-new-repo'
  | 'navigate-tags'
  | 'list-down'
  | 'list-up'
  | 'list-top'
  | 'list-bottom'
  | 'open-current'
  | 'focus-search'
  | 'focus-filter'
  | 'clear-filter'
  | 'toggle-theme'
  | 'enter-edit'
  | 'show-cheatsheet';

export interface ShortcutDef {
  /** Comma-separated key sequence as the user types it. Used as the
   *  cheat-sheet label and to drive the unit tests. */
  keys: string;
  /** Human-readable Chinese description shown next to the keys. */
  description: string;
  /** Stable action name — what the handler dispatches / invokes. */
  action: ShortcutAction;
  /** Free-form category used to group rows in the cheat sheet dialog. */
  category: 'navigation' | 'list' | 'actions' | 'help';
  /** When true, the shortcut fires even while focus is in a typing surface.
   *  Currently only used by the cheat sheet itself. */
  allowInTypingSurface?: boolean;
}

/**
 * The full catalogue, in cheat-sheet order. Grouped by category so the
 * dialog can render them in labelled sections.
 */
export const SHORTCUTS: readonly ShortcutDef[] = [
  // ── Navigation (g-prefix chords) ─────────────────────────────────────
  { keys: 'g a',     description: '前往添加 repo 页面',     action: 'navigate-new-repo', category: 'navigation' },
  { keys: 'g t',     description: '前往标签页',              action: 'navigate-tags',      category: 'navigation' },

  // ── List navigation ──────────────────────────────────────────────────
  { keys: 'j',       description: '在列表中下移选中行',      action: 'list-down',          category: 'list' },
  { keys: 'k',       description: '在列表中上移选中行',      action: 'list-up',            category: 'list' },
  { keys: 'g g',     description: '跳到列表顶部',            action: 'list-top',           category: 'list' },
  { keys: 'G',       description: '跳到列表底部',            action: 'list-bottom',        category: 'list' },
  { keys: 'o',       description: '打开当前选中行',          action: 'open-current',       category: 'list' },
  { keys: 'Enter',   description: '打开当前选中行（表格内）', action: 'open-current',      category: 'list' },

  // ── Actions ──────────────────────────────────────────────────────────
  { keys: 'n',       description: '添加 repo（跳到 /repos/new）', action: 'navigate-new-repo', category: 'actions' },
  { keys: '/',       description: '聚焦搜索框',              action: 'focus-search',       category: 'actions' },
  { keys: 'Cmd/Ctrl + K', description: '聚焦搜索框（命令面板）', action: 'focus-search',  category: 'actions' },
  { keys: 'f',       description: '聚焦标签筛选',            action: 'focus-filter',       category: 'actions' },
  { keys: 'c',       description: '清空全部筛选',            action: 'clear-filter',       category: 'actions' },
  { keys: 'Shift + D', description: '切换深浅色主题',         action: 'toggle-theme',       category: 'actions' },
  { keys: 'e',       description: '进入笔记编辑（仅详情页）', action: 'enter-edit',         category: 'actions' },

  // ── Help ─────────────────────────────────────────────────────────────
  { keys: '?',       description: '打开/关闭此速查表',        action: 'show-cheatsheet',    category: 'help', allowInTypingSurface: true },
];

/** Categories in cheat-sheet order. Rendered as section headers. */
export const SHORTCUT_CATEGORIES: readonly { id: ShortcutDef['category']; label: string }[] = [
  { id: 'navigation', label: '导航' },
  { id: 'list',       label: '列表选中' },
  { id: 'actions',    label: '动作' },
  { id: 'help',       label: '帮助' },
];

/** The DOM event name used for cross-component shortcut fan-out. */
export const SHORTCUT_EVENT = 'kbd:shortcut';

/** Detail object attached to every dispatched shortcut event. */
export interface ShortcutEventDetail {
  action: ShortcutAction;
  /** Original KeyboardEvent — useful for callers that want to know which
   *  physical key the user pressed (e.g. for modifier-aware UI). */
  source: KeyboardEvent;
}

/** Look up a shortcut by its stable action name. Returns undefined if the
 *  action isn't in the catalogue (e.g. a typo in a consumer). */
export function shortcutByAction(action: ShortcutAction): ShortcutDef | undefined {
  return SHORTCUTS.find((s) => s.action === action);
}