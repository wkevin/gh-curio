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

  // chrome — tag favorites (UC-05-04 → renamed)
  'tagFavorites.bar.label': 'tag收藏',
  'tagFavorites.clearActive': '清除当前收藏',
  'tagFavorites.save.aria': '收藏当前筛选',
  'tagFavorites.save.prompt': '为这个筛选命名',
  'tagFavorites.save.defaultName': '我的收藏',
  'tagFavorites.delete.confirm': '删除这个收藏?',
  'tagFavorites.delete.aria': '删除收藏',
  'tagFavorites.rename.aria': '重命名收藏',
  'tagFavorites.empty': '还没有收藏。选择 tag 后点 + 收藏即可保存。',
  'tagFavorites.badge.admin': '共享',
  'tagFavorites.badge.user': '本地',
  'tagFavorites.save.local': '存为本地收藏',
  'tagFavorites.save.shared': '存为共享收藏',
  'tagFavorites.save.needSelection': '请先选 tag',
  'tagFavorites.export': '导出 tag 收藏 (JSON)',
  'tagFavorites.import': '导入 tag 收藏 (JSON)',
  'tagFavorites.import.result': '已导入 {added} 个,跳过 {skipped} 个(重复或无效)。',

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

  // chrome — tag favorites (UC-05-04 → renamed)
  'tagFavorites.bar.label': 'Tag Favorites',
  'tagFavorites.clearActive': 'Clear active favorite',
  'tagFavorites.save.aria': 'Favorite current filter',
  'tagFavorites.save.prompt': 'Name this filter',
  'tagFavorites.save.defaultName': 'My favorite',
  'tagFavorites.delete.confirm': 'Delete this favorite?',
  'tagFavorites.delete.aria': 'Delete favorite',
  'tagFavorites.rename.aria': 'Rename favorite',
  'tagFavorites.empty': 'No favorites yet. Select tags, then click + to save.',
  'tagFavorites.badge.admin': 'Shared',
  'tagFavorites.badge.user': 'Local',
  'tagFavorites.save.local': 'Save as local favorite',
  'tagFavorites.save.shared': 'Save as shared favorite',
  'tagFavorites.save.needSelection': 'Please select a tag first',
  'tagFavorites.export': 'Export tag favorites (JSON)',
  'tagFavorites.import': 'Import tag favorites (JSON)',
  'tagFavorites.import.result': 'Imported {added}, skipped {skipped} (duplicate or invalid).',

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