/**
 * Locale-pinned date/time formatting helpers.
 *
 * The whole UI is Chinese-first, so any Date that gets rendered through
 * `toLocaleDateString()` / `toLocaleString()` / `toLocaleTimeString()` would
 * otherwise pick up the host machine's locale (e.g. en-US produces
 * `1/15/2024`). Centralising the locale here keeps every surface aligned
 * with `zh-CN` and gives unit tests a single import to assert against.
 *
 * Format options are pinned explicitly rather than relying on the
 * runtime's `zh-CN` defaults so the output stays stable across Node
 * versions and ICU data revisions.
 */

/**
 * Locale for every date/time formatter in this module. Pinned at module
 * scope so a typo somewhere can't accidentally regress to the host locale.
 */
const LOCALE = 'zh-CN';

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
};

const DATETIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
};

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
};

/**
 * Anything `Date()` can accept: ISO string, numeric millis, or `Date`.
 * We coerce to `Date` inside each helper so callers don't have to.
 */
type DateInput = string | number | Date | null | undefined;

/**
 * Render the date portion of an ISO timestamp in the user's local
 * timezone using `zh-CN` (e.g. `"2024/01/15"`).
 *
 * Returns `''` for empty / invalid input so the caller can decide whether
 * to omit the field entirely.
 */
export function formatLocalDate(input: DateInput): string {
  if (input == null || input === '') return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(LOCALE, DATE_OPTIONS);
}

/**
 * Render both the date and the time of an ISO timestamp in the user's
 * local timezone using `zh-CN` (e.g. `"2024/01/15 18:30:45"`). Suitable
 * for "when was this thing touched" style hints where seconds matter
 * (e.g. the trash page).
 */
export function formatLocalDateTime(input: DateInput): string {
  if (input == null || input === '') return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(LOCALE, DATETIME_OPTIONS);
}

/**
 * Render only the time portion of an ISO timestamp in the user's local
 * timezone using `zh-CN` (e.g. `"18:30:45"`). Used for ephemeral "last
 * refreshed" hints where the date would be visual noise.
 */
export function formatLocalTime(input: DateInput): string {
  if (input == null || input === '') return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(LOCALE, TIME_OPTIONS);
}

/**
 * IF-16-01 — relative-time hint for "上次刷新: <相对时间>".
 *
 * Buckets a timestamp into one of: just-now (under a minute),
 * N 分钟前, N 小时前, N 天前, N 个月前 (>= 30 days), or N 年前
 * (>= 365 days). Falls back to a full local date for timestamps
 * more than 5 years old (avoids "10 年前" lies for ancient repos).
 *
 * Returns `''` for empty / invalid input so the caller can decide
 * whether to render a placeholder.
 */
export function formatRelativeTime(input: DateInput, now: Date = new Date()): string {
  if (input == null || input === '') return '';
  const d = new Date(input);
  const ms = now.getTime() - d.getTime();
  if (Number.isNaN(d.getTime()) || ms < 0) return '';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  if (days < 365) return `${Math.floor(days / 30)} 个月前`;
  if (days < 365 * 5) return `${Math.floor(days / 365)} 年前`;
  // For ancient timestamps fall back to the absolute date — keeps the
  // label honest rather than guessing years-old granularity.
  return formatLocalDate(d);
}