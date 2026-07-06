import type { UiVisibility } from './ui-visibility';
import { isAdminRequest } from './ui-visibility';

/**
 * M13-T1 — server-action permission gate.
 *
 * Every write server action consults `requirePermission(visibility, key)`
 * at the top of its body, BEFORE doing any I/O. If the corresponding
 * boolean in the visibility matrix is `false`, the action throws a
 * `PermissionDeniedError` (carrying a stable `code: 'PERMISSION_DENIED'`
 * field for client-side error translation).
 *
 * Why a dedicated error type?
 * - The client uses the `code` field to render a friendly amber card
 *   ("当前配置不允许此操作"); a generic `Error` would force the client to
 *   parse the message string.
 * - The `permission` field lets the UI decide whether to hide the
 *   affordance that just got attempted (e.g. hide a delete button after
 *   the user got told no).
 *
 * Security note: this is purely a server-side defence. A malicious client
 * bypassing the UI cannot bypass this gate, because each write action
 * re-validates against the live config at action invocation time. The UI
 * gating is a *user-experience* nicety; the server check is what actually
 * keeps unauthorised writes off disk.
 */
export class PermissionDeniedError extends Error {
  /** Stable code for client-side translation (see `lib/friendly-error.ts`). */
  readonly code = 'PERMISSION_DENIED' as const;
  /** Which visibility field the action was trying to use. */
  readonly permission: keyof UiVisibility;

  constructor(
    permission: keyof UiVisibility,
    message?: string,
  ) {
    super(
      message ??
        `权限不足：当前 config.uiVisibility.${permission} = false（操作被拒绝）`,
    );
    this.name = 'PermissionDeniedError';
    this.permission = permission;
  }
}

export type UiVisibilityKey = keyof UiVisibility;

/**
 * Read the visibility field for `key` and throw `PermissionDeniedError`
 * when it is `false`. Accepts either a fully-resolved visibility object
 * or a promise resolving to one, so callers can pass
 * `getUiVisibility()` directly without `await`:
 *
 *     export async function addRepoAction(...) {
 *       await requirePermission(getUiVisibility(), 'canAddRepo');
 *       // ... existing write logic
 *     }
 *
 * Awaiting here (rather than at the call-site) keeps the actions uniform
 * and lets future optimisations (e.g. short-circuit on a cache hit) drop
 * in transparently.
 */
export async function requirePermission(
  visibility: UiVisibility | Promise<UiVisibility>,
  key: UiVisibilityKey,
): Promise<void> {
  // Admins can do anything from regular pages; the uiVisibility matrix
  // applies only to guests / not-yet-logged-in users.
  if (await isAdminRequest()) return;
  const v = await visibility;
  if (!v[key]) {
    throw new PermissionDeniedError(key);
  }
}
