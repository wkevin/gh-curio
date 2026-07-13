import { TRANSLATIONS, type Dict } from './dictionaries';
import type { Locale } from '../user-config';

/**
 * IF-10-06 — translation lookup with zh fallback.
 *
 * Server-safe (no React / no `window` / no hooks). Both the server
 * (RSC pages reading `dict[key]`) and the client (`useLocale()` hook)
 * funnel through this single helper so the fallback rules are uniform.
 *
 * The IF-10-06 upgrade — dev vs prod logging — is centralised here so
 * the rule ("dev = console.error so the developer notices; prod =
 * console.warn so we don't drown Sentry") is applied at the single
 * place that can detect the miss.
 */

export function translate(locale: Locale, key: string): string {
  const primary = TRANSLATIONS[locale];
  const fallback: Dict | undefined = locale !== 'zh' ? TRANSLATIONS.zh : undefined;
  const value = primary[key] ?? fallback?.[key];
  if (value === undefined) {
    logMissingKey(locale, key);
    // Returning the key as last resort — UI never renders empty.
    return key;
  }
  return value;
}

function logMissingKey(locale: Locale, key: string): void {
  // We can't reach `process.env.NODE_ENV` here in a way that's safe at
  // every call site (it's evaluated at build time on the client), so we
  // discriminate by `typeof window`: a present window = browser = dev
  // or production depending on the bundle. The Next.js bundler replaces
  // `process.env.NODE_ENV` with the literal at build, so this check is
  // a constant `true` or `false` after compilation.
  const isDev = process.env.NODE_ENV !== 'production';
  const msg = `[i18n] missing translation key "${key}" for locale "${locale}"`;
  if (isDev) {
    // Loud so the dev sees it during local testing; Sentry captures
    // console.error in dev too if it's wired up.
    // eslint-disable-next-line no-console
    console.error(msg);
  } else {
    // eslint-disable-next-line no-console
    console.warn(msg);
  }
}