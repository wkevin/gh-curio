'use server';

/**
 * M13-T2 — Server actions backing the `/admin` page.
 *
 * The `/admin` page is gated by `middleware.ts`, so by the time these
 * actions run we already know the caller has a valid
 * `gh-curio-admin` cookie. Defence in depth: the actions verify the
 * cookie again at the top of the body, so a tampered client (or a
 * future middleware change) cannot drop a write through.
 *
 * The actions are intentionally tiny — the heavy lifting (load +
 * lock + write + cache invalidation) lives in
 * `lib/admin-config.ts` and was unit-tested independently.
 */
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import {
  UiVisibilityFieldSchema,
  restoreUiVisibilityDefaults,
  setUiVisibilityField,
} from '@/lib/admin-config';
import {
  ADMIN_COOKIE_NAME,
  getAdminToken,
  verifyCookieValue,
} from '@/lib/admin-token';

/**
 * Thrown by `requireAdminAuth()` when the cookie is missing or
 * invalid. Carries a code so the client can render the right card
 * (`PERMISSION_DENIED`-style vs `SESSION_EXPIRED`).
 */
class AdminSessionExpiredError extends Error {
  readonly code = 'ADMIN_SESSION_EXPIRED' as const;
  constructor() {
    super('Admin session expired or missing. Please log in again.');
    this.name = 'AdminSessionExpiredError';
  }
}

/**
 * Read the admin cookie and verify it against the server's
 * `CURIO_ADMIN_TOKEN`. Throws `AdminSessionExpiredError` on any
 * mismatch — the middleware should never let an unauthenticated call
 * reach here, so a throw from this function indicates either a stale
 * cookie (between the middleware check and the action invocation) or
 * a tampered client trying to bypass the UI gate.
 */
async function requireAdminAuth(): Promise<void> {
  const c = await cookies();
  const cookie = c.get(ADMIN_COOKIE_NAME)?.value ?? null;
  const secret = getAdminToken();
  if (!secret) {
    throw new AdminSessionExpiredError();
  }
  if (!verifyCookieValue(cookie, secret)) {
    throw new AdminSessionExpiredError();
  }
}

/**
 * Write a single `uiVisibility` boolean to `data/config.json`.
 *
 * Mirrors the rest of the action surface: Zod-parsed input at the top,
 * `revalidatePath` at the bottom so a future visit to `/` sees the
 * new visibility (the navbar's "添加 repo" + "回收站" entries depend
 * on it).
 *
 * The action is idempotent: calling it with the same value writes the
 * same file (and bumps mtime), but the disk state is byte-identical
 * in terms of content. Tests rely on this to drive a sequential
 * "toggle off → toggle on" cycle.
 */
export async function updateUiVisibilityAction(input: unknown): Promise<void> {
  await requireAdminAuth();
  const { key, value } = UiVisibilityFieldSchema.parse(input);
  await setUiVisibilityField({ key, value });
  // The matrix affects every nav-driven page — broadest revalidation
  // we can do without a full page rebuild. Admin page itself also
  // refreshes so the toggle UI shows the new state.
  revalidatePath('/', 'layout');
  revalidatePath('/admin');
}

export async function restoreUiVisibilityDefaultsAction(): Promise<void> {
  await requireAdminAuth();
  await restoreUiVisibilityDefaults();
  revalidatePath('/', 'layout');
  revalidatePath('/admin');
}
