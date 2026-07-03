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