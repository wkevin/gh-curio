import {
  DEFAULT_UI_VISIBILITY,
  loadConfig,
  type UiVisibility,
} from './config';
import { cookies } from 'next/headers';
import { verifyCookieValue, getAdminToken } from './admin-token';

/**
 * Admin override — every boolean true. Returned for authenticated admin
 * sessions (verified via the `gh-curio-admin` cookie) so admins can do
 * everything from the regular pages without having to flip each
 * `uiVisibility` switch in `/admin`. The matrix still applies to everyone
 * else (anonymous visitors / not-yet-logged-in users).
 */
export const ADMIN_UI_VISIBILITY: UiVisibility = {
  canAddRepo: true,
  canDeleteRepo: true,
  canEditRepoTags: true,
  canEditRepoNotes: true,
  canAddTag: true,
  canDeleteTag: true,
  canManageTaxonomy: true,
  canViewTrash: true,
  canEmptyTrash: true,
};

/**
 * Cheap cookie probe — does NOT verify the HMAC signature. Used to
 * short-circuit before paying the cost of the verify call when the cookie
 * isn't present at all.
 */
async function readAdminCookie(): Promise<string | undefined> {
  try {
    const c = (await cookies()).get('gh-curio-admin');
    return c?.value;
  } catch {
    return undefined;
  }
}

/**
 * Verify the current request's admin cookie. Returns false on missing /
 * malformed / expired / forged cookies. Used by `getUiVisibility` and
 * `requirePermission` to grant admin override.
 */
export async function isAdminRequest(): Promise<boolean> {
  const value = await readAdminCookie();
  if (!value) return false;
  const secret = getAdminToken();
  if (!secret) return false;
  try {
    return verifyCookieValue(value, secret);
  } catch {
    return false;
  }
}

/**
 * M13-T1 — UI visibility loader.
 *
 * Reads the `uiVisibility` block out of `data/config.json` (via the cached
 * `loadConfig` helper) and returns the boolean matrix that gates both the
 * UI affordances and the server-action write paths.
 *
 * Behaviour:
 * - **Happy path** — returns the schema-validated block from
 *   `data/config.json`. Per-field `.default(...)` rules mean a partially-
 *   written config still gets the right values.
 * - **Missing / corrupt / schema-violating config** — falls back to
 *   `DEFAULT_UI_VISIBILITY` rather than throwing. This is intentional: the
 *   visibility matrix is a soft control, and we'd rather render a slightly
 *   over-permissive page than 500 the home page on a typo. The cost of a
 *   permissive fallback is bounded — the *server actions* re-check the
 *   matrix before touching disk, so a permissive read can't accidentally
 *   lead to a destructive write.
 * - **Admin session** — if the request carries a valid `gh-curio-admin`
 *   cookie, returns `ADMIN_UI_VISIBILITY` (every field true). Admins can
 *   operate everything from regular pages; the `/admin` toggle UI is only
 *   relevant for guests. This matches the product decision documented in
 *   `docs/prd.md` §2 target #6 + tasks.md M13-T2.
 *
 * The mtime cache lives in `lib/config.ts:loadConfig`; calling this helper
 * repeatedly is cheap (a single async hop that resolves to the cached
 * object). Tests use `clearConfigCache()` from `lib/config.ts` to force a
 * re-read.
 */
export async function getUiVisibility(): Promise<UiVisibility> {
  if (await isAdminRequest()) {
    return ADMIN_UI_VISIBILITY;
  }
  try {
    const config = await loadConfig();
    return config.uiVisibility;
  } catch {
    return { ...DEFAULT_UI_VISIBILITY };
  }
}

export { DEFAULT_UI_VISIBILITY };
export type { UiVisibility };
