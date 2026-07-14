'use client';

import { useState, useTransition, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Palette, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/i18n/locale-client';
import {
  THEME_PRESETS,
  PRESET_PALETTES,
  type ThemePreset,
} from '@/lib/theme-presets';
import { setThemePresetAction } from '@/server/actions/preferences';

/**
 * UC-07-05 — theme preset picker.
 *
 * Dropdown next to the dark/light toggle. Each preset is rendered as a row
 * with a 4-dot color swatch (shape / modality / task / domain-app) so the
 * user can preview the palette before committing. Selecting a row:
 *   1. fires `setThemePresetAction` server action
 *   2. on success, re-renders with the new palette applied
 *   3. on failure, shows an inline error toast
 *
 * Hydration: the `<html data-theme-preset>` attribute is set server-side
 * (in `app/layout.tsx`) based on the saved preset. We read the live
 * attribute on mount so the picker reflects whatever is currently
 * applied (in case the user toggled elsewhere).
 */
export function ThemePresetPicker({ initial }: { initial: ThemePreset }) {
  const router = useRouter();
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<ThemePreset>(initial);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const handleSelect = (preset: ThemePreset) => {
    if (preset === active || isPending) return;
    setError(null);
    startTransition(async () => {
      const result = await setThemePresetAction(preset);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // Apply optimistically so the palette flips BEFORE the server re-render
      // — otherwise there's a flash where the dropdown is closed but the page
      // still shows the old colors.
      document.documentElement.setAttribute('data-theme-preset', preset);
      setActive(preset);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div ref={popoverRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t('theme.preset.label')}
        disabled={isPending}
        className="inline-flex items-center gap-1 rounded-md border bg-card p-0.5 px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <Palette className="h-3.5 w-3.5" />
        <span aria-hidden="true">{t(`theme.preset.${active}`)}</span>
        <ChevronDown className="h-3 w-3" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-1 w-64 rounded-md border bg-card p-1 shadow-lg"
        >
          {THEME_PRESETS.map((preset) => {
            const palette = PRESET_PALETTES[preset];
            return (
              <button
                key={preset}
                type="button"
                role="menuitemradio"
                aria-checked={active === preset}
                onClick={() => handleSelect(preset)}
                className={cn(
                  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-muted',
                  active === preset && 'bg-muted',
                )}
              >
                <span className="flex shrink-0 gap-0.5">
                  <Swatch color={palette.shape} />
                  <Swatch color={palette.modality} />
                  <Swatch color={palette.task} />
                  <Swatch color={palette.domainApp} />
                </span>
                <span className="flex-1 truncate">{t(`theme.preset.${preset}`)}</span>
              </button>
            );
          })}
          {error && (
            <p className="border-t px-2 py-1.5 text-xs text-red-600 dark:text-red-400" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-3 w-3 rounded-full border"
      style={{ background: `hsl(${color})` }}
    />
  );
}