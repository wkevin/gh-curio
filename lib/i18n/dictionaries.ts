import type { Locale } from '../user-config';

/**
 * IF-10-06 — i18n dictionaries.
 *
 * For v0.3 we ship **two locales**: `zh` (default; the existing zh-CN
 * strings) and `en` (English). The English dictionary is intentionally
 * a thin stub covering only the chrome bits the user can toggle /
 * see on first paint — view toggle, locale toggle, common errors.
 * Most page strings remain hard-coded zh-CN until a later sweep
 * (out of v0.3 scope; see tasks.md).
 *
 * Resolution rules (see `lib/i18n/translate.ts`):
 *   1. Look up `key` in the requested locale.
 *   2. If missing AND locale !== 'zh', fall back to 'zh' (the canonical).
 *   3. If still missing, return the key itself (so the UI is never blank).
 *      `lib/i18n/translate.ts` logs `console.error` in dev / `console.warn`
 *      in prod for these misses (IF-10-06 upgrade).
 *
 * Adding a new locale later: add the literal to `Locale` in
 * `lib/user-config.ts`, add a new dictionary constant below, and add a
 * case to `TRANSLATIONS`. No other file should need to change.
 */

export type Dict = Record<string, string>;

export const ZH: Dict = {
  // chrome — view toggle
  'view.toggle.label': '视图切换',
  'view.toggle.card': '卡片',
  'view.toggle.list': '列表',
  'view.toggle.cardTitle': '卡片视图',
  'view.toggle.listTitle': '列表视图',

  // chrome — locale toggle
  'locale.toggle.label': '语言',
  'locale.toggle.zh': '中文',
  'locale.toggle.en': 'English',
  'locale.toggle.openMenu': '打开语言菜单',

  // common errors
  'error.generic': '操作失败，请稍后重试。',
  'error.locale.saveFailed': '切换语言失败：',
  'error.locale.rolledBack': '已恢复为之前的语言。',

  // chrome — tag presets (UC-05-04)
  'view.bar.label': '视图',
  'view.clearActive': '清除当前视图',
  'view.save.aria': '保存当前筛选为视图',
  'view.save.prompt': '把这个筛选存为视图',
  'view.save.defaultName': '我的视图',
  'view.delete.confirm': '删除这个视图？',
  'view.delete.aria': '删除视图',
  'view.rename.aria': '重命名视图',
  'view.empty': '还没有保存的视图。点击 ★ 把当前筛选存为视图。',
  'view.badge.admin': '共享',
  'view.badge.user': '本地',
  'view.save.local': '存为本地视图',
  'view.save.shared': '存为共享视图',
  'view.save.needSelection': '请先选 tag',
  'view.export': '导出本地视图(JSON)',
  'view.import': '导入本地视图(JSON)',
  'view.import.result': '已导入 {added} 个视图,跳过 {skipped} 个(重复或无效)。',

  // chrome — theme presets (UC-07-05)
  'theme.preset.label': '主题色',
  'theme.preset.default': '默认',
  'theme.preset.ocean': '海洋',
  'theme.preset.forest': '森林',
  'theme.preset.sunset': '日落',
  'theme.preset.lavender': '薰衣草',
};

export const EN: Dict = {
  // chrome — view toggle
  'view.toggle.label': 'View',
  'view.toggle.card': 'Grid',
  'view.toggle.list': 'List',
  'view.toggle.cardTitle': 'Card view',
  'view.toggle.listTitle': 'List view',

  // chrome — locale toggle
  'locale.toggle.label': 'Language',
  'locale.toggle.zh': '中文',
  'locale.toggle.en': 'English',
  'locale.toggle.openMenu': 'Open language menu',

  // common errors
  'error.generic': 'Action failed. Please try again.',
  'error.locale.saveFailed': 'Failed to switch language: ',
  'error.locale.rolledBack': 'Reverted to previous language.',

  // chrome — tag presets (UC-05-04)
  'view.bar.label': 'Views',
  'view.clearActive': 'Clear active view',
  'view.save.aria': 'Save current filter as a view',
  'view.save.prompt': 'Name this filter',
  'view.save.defaultName': 'My view',
  'view.delete.confirm': 'Delete this view?',
  'view.delete.aria': 'Delete view',
  'view.rename.aria': 'Rename view',
  'view.empty': 'No tag presets yet. Click ★ to save the current filter as a view.',
  'view.badge.admin': 'Shared',
  'view.badge.user': 'Local',
  'view.save.local': 'Save as local view',
  'view.save.shared': 'Save as shared view',
  'view.save.needSelection': 'Please select a tag first',
  'view.export': 'Export local views (JSON)',
  'view.import': 'Import local views (JSON)',
  'view.import.result': 'Imported {added} view(s), skipped {skipped} (duplicate or invalid).',

  // chrome — theme presets (UC-07-05)
  'theme.preset.label': 'Accent',
  'theme.preset.default': 'Default',
  'theme.preset.ocean': 'Ocean',
  'theme.preset.forest': 'Forest',
  'theme.preset.sunset': 'Sunset',
  'theme.preset.lavender': 'Lavender',
};

export const TRANSLATIONS: Record<Locale, Dict> = {
  zh: ZH,
  en: EN,
};

/**
 * Locales that should appear in the language dropdown, in display
 * order. Matches `TRANSLATIONS` keys (validated at module load via
 * the assertion below).
 */
export const LOCALE_OPTIONS: ReadonlyArray<{ value: Locale; labelKey: string }> = [
  { value: 'zh', labelKey: 'locale.toggle.zh' },
  { value: 'en', labelKey: 'locale.toggle.en' },
];

// Compile-time-ish guard: every option must have a matching entry in
// TRANSLATIONS. Keeps `LOCALE_OPTIONS` and `TRANSLATIONS` in sync.
const _exhaustive: ReadonlyArray<Locale> = LOCALE_OPTIONS.map((o) => o.value);
void _exhaustive;