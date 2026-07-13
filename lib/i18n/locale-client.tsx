'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import type { Locale } from '../user-config';
import { setLocaleAction } from '@/server/actions/locale';
import { translate } from './translate';

/**
 * IF-10-06 — LocaleProvider + useLocale hook.
 *
 * The locale itself is **server-resolved** (RSC reads
 * `$USER_ROOT/config.json` on first paint and passes the initial value
 * down via the `initialLocale` prop). The provider is a thin client-
 * side store so the toggle UI can update the in-memory locale
 * immediately, persist it via a server action, and trigger a router
 * refresh so all server components re-render with the new locale
 * (UC-07-08: 切换后整页立即重渲染).
 *
 * Splitting the concern:
 *   - `locale`         — current value (source of truth for hooks)
 *   - `t(key)`         — translate helper, scoped to current locale
 *   - `setLocale(next)` — optimistic update + persist + rollback
 *
 * Optimistic update + rollback pattern (IF-10-07 upgrade):
 *   1. Save previous locale in a closure.
 *   2. Set new locale in state immediately (so the UI updates without
 *      waiting for the round-trip).
 *   3. Fire server action.
 *   4. On failure, restore previous locale + surface `error`.
 */
type LocaleCtx = {
  locale: Locale;
  t: (key: string) => string;
  setLocale: (next: Locale) => Promise<void>;
  error: string | null;
  clearError: () => void;
};

const Ctx = createContext<LocaleCtx | null>(null);

export function LocaleProvider({
  initialLocale,
  initialError,
  children,
}: {
  initialLocale: Locale;
  initialError: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [error, setError] = useState<string | null>(initialError);

  const t = useCallback((key: string) => translate(locale, key), [locale]);

  const setLocale = useCallback(
    async (next: Locale) => {
      if (next === locale) return;
      const prev = locale;
      // Optimistic — flip state first so the UI reflects the change
      // immediately, even if the server action takes a few hundred ms.
      setLocaleState(next);
      setError(null);
      const err = await setLocaleAction(next);
      if (err) {
        // Roll back on failure (IF-10-07 upgrade).
        setLocaleState(prev);
        setError(err);
        return;
      }
      // UC-07-08 — re-render all server components under this layout
      // so server-side strings pick up the new locale too.
      router.refresh();
    },
    [locale, router],
  );

  const clearError = useCallback(() => setError(null), []);

  const value = useMemo<LocaleCtx>(
    () => ({ locale, t, setLocale, error, clearError }),
    [locale, t, setLocale, error, clearError],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * Read the current locale + translator + setter. Throws if used
 * outside `<LocaleProvider>` so a missing-provider mistake surfaces
 * during development rather than at runtime with `undefined`.
 */
export function useLocale(): LocaleCtx {
  const v = useContext(Ctx);
  if (!v) {
    throw new Error('useLocale must be used inside <LocaleProvider>');
  }
  return v;
}