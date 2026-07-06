import {
  DEFAULT_UI_VISIBILITY,
  loadConfig,
  type UiVisibility,
} from './config';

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
 *
 * The mtime cache lives in `lib/config.ts:loadConfig`; calling this helper
 * repeatedly is cheap (a single async hop that resolves to the cached
 * object). Tests use `clearConfigCache()` from `lib/config.ts` to force a
 * re-read.
 */
export async function getUiVisibility(): Promise<UiVisibility> {
  try {
    const config = await loadConfig();
    return config.uiVisibility;
  } catch {
    return { ...DEFAULT_UI_VISIBILITY };
  }
}

export { DEFAULT_UI_VISIBILITY };
export type { UiVisibility };
