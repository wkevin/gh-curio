'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Languages } from 'lucide-react';
import { useLocale } from '@/lib/i18n/locale-client';
import { LOCALE_OPTIONS } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/user-config';

/**
 * UC-07-07 + UC-07-07 upgrade — language dropdown.
 *
 * - Click outside / Escape closes the menu.
 * - j / k (or ↓ / ↑) navigate options while the menu is open.
 * - Enter / Space selects the highlighted option.
 * - The selected option is marked with `aria-checked` + `aria-current`.
 *
 * The `useLocale()` hook gives us `t()` + `setLocale()` so this
 * component is locale-agnostic — same JSX renders Chinese or English
 * labels depending on the active locale.
 */
export function LocaleToggle() {
  const { locale, setLocale, t, error, clearError } = useLocale();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<number>(() =>
    Math.max(
      0,
      LOCALE_OPTIONS.findIndex((o) => o.value === locale),
    ),
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const el = containerRef.current;
      if (el && !el.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep highlight in range if the active locale changes (e.g. rollback).
  useEffect(() => {
    const idx = LOCALE_OPTIONS.findIndex((o) => o.value === locale);
    if (idx >= 0) setHighlight(idx);
  }, [locale]);

  // Auto-clear the error banner after a few seconds so it doesn't linger.
  useEffect(() => {
    if (!error) return;
    const id = setTimeout(clearError, 4000);
    return () => clearTimeout(id);
  }, [error, clearError]);

  async function pick(value: Locale) {
    setOpen(false);
    await setLocale(value);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'Escape') {
      setOpen(false);
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => (h + 1) % LOCALE_OPTIONS.length);
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => (h - 1 + LOCALE_OPTIONS.length) % LOCALE_OPTIONS.length);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) {
        const opt = LOCALE_OPTIONS[highlight];
        if (opt) void pick(opt.value);
      } else {
        setOpen(true);
      }
    }
  }

  function onMenuKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      setOpen(false);
      (containerRef.current?.querySelector('button[data-locale-trigger]') as HTMLElement | null)?.focus();
    }
  }

  // Focus the highlighted option when the menu opens.
  useEffect(() => {
    if (open) itemRefs.current[highlight]?.focus();
  }, [open, highlight]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        data-locale-trigger
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('locale.toggle.openMenu')}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onKeyDown}
        className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-1 text-xs font-medium focus:outline-none"
      >
        <Languages className="h-3.5 w-3.5" aria-hidden="true" />
        {t('locale.toggle.label')}
        <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('locale.toggle.label')}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 z-10 mt-1 min-w-[8rem] rounded-md border bg-card p-1 shadow-md"
        >
          {LOCALE_OPTIONS.map((opt, idx) => (
            <button
              key={opt.value}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={opt.value === locale}
              aria-current={opt.value === locale ? 'true' : undefined}
              onClick={() => void pick(opt.value)}
              onKeyDown={onKeyDown}
              onMouseEnter={() => setHighlight(idx)}
              className={
                'flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs focus:outline-none ' +
                (idx === highlight
                  ? 'bg-accent text-accent-foreground'
                  : 'hover:bg-accent hover:text-accent-foreground')
              }
            >
              <span>{t(opt.labelKey)}</span>
              {opt.value === locale && (
                <span aria-hidden="true" className="text-[10px] opacity-70">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="absolute right-0 z-20 mt-1 max-w-xs rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] text-red-800 shadow-md dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </div>
      )}
    </div>
  );
}