'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  loadUserConfig,
  saveUserConfig,
  trySaveUserConfig,
  type ThemePreset,
} from '@/lib/user-config';

/**
 * UC-01-02 — view preference (card | list).
 *
 * Persisted as a plain cookie (`gh-curio-view`), NOT in `$USER_ROOT/config.json`:
 *   - this is a per-browser visual preference, not part of the user's knowledge base
 *   - the file-store is git-portable across machines; per-browser UI prefs are not
 *   - the value is non-sensitive (no security boundary), so no HMAC signing
 *
 * The server reads it in `app/page.tsx` as a fallback when `?view=` is absent
 * (e.g. user navigated to `/repos/foo` and clicked the home link back).
 */

const ViewSchema = z.enum(['card', 'list']);

const VIEW_COOKIE = 'gh-curio-view';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

export async function setViewPreference(view: 'card' | 'list'): Promise<void> {
  const parsed = ViewSchema.parse(view);
  const store = await cookies();
  store.set({
    name: VIEW_COOKIE,
    value: parsed,
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: COOKIE_MAX_AGE,
  });
}

/**
 * UC-07-05 — theme preset.
 *
 * Persisted in `$USER_ROOT/config.json` (alongside locale) so it follows
 * the user across browsers / machines on the same file-store. Distinct
 * from `gh-curio-theme` cookie (which carries dark/light/system) — a
 * preset changes the accent palette; the dark/light toggle stays
 * independent so users can compose "system" + "sunset" or "dark" + "ocean".
 *
 * Returns the new preset on success, or a friendly Chinese error message
 * on failure (mirrors the locale setter pattern from IF-10-07).
 */
export async function setThemePresetAction(
  preset: ThemePreset,
): Promise<{ ok: true; preset: ThemePreset } | { ok: false; error: string }> {
  const current = await loadUserConfig();
  if (current.themePreset === preset) {
    return { ok: true, preset };
  }
  const error = await trySaveUserConfig({ ...current, themePreset: preset });
  if (error) {
    return { ok: false, error };
  }
  revalidatePath('/', 'layout');
  return { ok: true, preset };
}