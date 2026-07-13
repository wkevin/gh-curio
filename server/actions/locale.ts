'use server';

import { z } from 'zod';
import {
  trySaveUserConfig,
  type Locale,
  DEFAULT_USER_CONFIG,
  loadUserConfig,
} from '@/lib/user-config';

const LocaleSchema = z.enum(['zh', 'en']);

/**
 * IF-10-07 — locale server action.
 *
 * Returns a Chinese error message on failure (or `null` on success).
 * The caller (LocaleProvider) uses this string to:
 *   1. Roll back the optimistic in-memory locale update.
 *   2. Surface the error to the user.
 *
 * We deliberately return the message rather than throwing — throwing
 * would also trigger Next.js' default error overlay, which is too
 * loud for a UI toggle that the user can retry with one click.
 */
export async function setLocaleAction(locale: Locale): Promise<string | null> {
  const parsed = LocaleSchema.parse(locale);
  // Read the previous state so the rollback path can show "reverted"
  // if save fails. This is best-effort: if load itself fails we still
  // try the save (otherwise a corrupt config would lock the user out
  // of changing locale).
  const prev = await loadUserConfig().catch(() => DEFAULT_USER_CONFIG);
  const err = await trySaveUserConfig({ ...prev, locale: parsed });
  return err;
}