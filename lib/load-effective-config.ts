import type { AppConfig, UiVisibility } from './config';
import { AUDIT_ACTIONS, type AuditAction } from './audit-log';

/**
 * IF-18-01 — effective-config merge (pure, no fs).
 *
 * gh-curio ships defaults in `$ROOT/data/config.json` (checked into git) and
 * lets a deployed user override them in `$USER_ROOT/config.json` (gitignored).
 * A `git pull` upgrade updates the shipped defaults without touching the
 * user's overrides, and the user's overrides survive because they live in a
 * separate, per-key file.
 *
 * Read chain (see `lib/config.ts:loadConfig`):
 *   USER_ROOT/config.json (per-key override)  →  ROOT/data/config.json  →  DEFAULT_CONFIG
 *
 * This module is the PURE core: given a validated `base` (ROOT/DEFAULT) and a
 * raw `override` object (whatever JSON the user has in USER_ROOT/config.json —
 * which may ALSO contain unrelated UserConfig keys like `locale` /
 * `themePreset`, IF-10-07), it returns the merged AppConfig. It imports only
 * TYPES from `lib/config.ts` (erased at build) so there is no runtime import
 * cycle — `lib/config.ts` can freely depend on this module.
 *
 * Merge rules:
 *   - Unknown / malformed override → ignored (return base) rather than throw:
 *     a bad override must not brick the app. The user-config loader
 *     (`lib/user-config.ts`) surfaces its own errors for the locale path.
 *   - `uiVisibility` merges PER FIELD — the override only carries the keys the
 *     admin actually toggled, so a later default change in ROOT still reaches
 *     the untouched keys. (DOD: "USER_ROOT 缺 key 才回退 ROOT".)
 *   - `theme` / `defaultSort` / `columnsVisible` override wholesale when
 *     present and well-typed; otherwise the base value stands.
 */

// Duplicated (not imported as a value) to keep this module free of any runtime
// dependency on `lib/config.ts`. The `satisfies` guard fails the build if the
// two lists ever drift out of sync.
const UI_VISIBILITY_KEYS = [
  'canAddRepo',
  'canDeleteRepo',
  'canEditRepoTags',
  'canEditRepoNotes',
  'canAddTag',
  'canDeleteTag',
  'canManageTaxonomy',
  'canViewTrash',
  'canEmptyTrash',
] as const satisfies readonly (keyof UiVisibility)[];

const KNOWN_COLUMNS = [
  'stars',
  'shape',
  'modality',
  'task',
  'domain',
  'status',
  'priority',
  'fetchedAt',
] as const;

export function mergeEffectiveConfig(base: AppConfig, override: unknown): AppConfig {
  if (!override || typeof override !== 'object') return base;
  const o = override as Record<string, unknown>;

  const result: AppConfig = {
    ...base,
    defaultSort: { ...base.defaultSort },
    columnsVisible: [...base.columnsVisible],
    uiVisibility: { ...base.uiVisibility },
    // IF-26-01 — rss.actions is overridden as a whole. Empty array is a
    // valid user choice (→ empty feed); unknown action strings are filtered
    // out rather than rejected so a typo can't silently 500 the app.
    rss: { ...base.rss, actions: [...base.rss.actions] },
  };

  // theme — only the three legal values override.
  if (o.theme === 'light' || o.theme === 'dark' || o.theme === 'system') {
    result.theme = o.theme;
  }

  // defaultSort — per-field so a partial override still keeps the other half.
  if (o.defaultSort && typeof o.defaultSort === 'object') {
    const ds = o.defaultSort as Record<string, unknown>;
    if (typeof ds.by === 'string' && ds.by.length > 0) result.defaultSort.by = ds.by;
    if (ds.order === 'asc' || ds.order === 'desc') result.defaultSort.order = ds.order;
  }

  // columnsVisible — accept only known columns; ignore the field entirely if
  // any entry is bogus (all-or-nothing to avoid a silently truncated list).
  if (Array.isArray(o.columnsVisible)) {
    const cols = o.columnsVisible;
    const allKnown = cols.every(
      (c): c is (typeof KNOWN_COLUMNS)[number] =>
        typeof c === 'string' && (KNOWN_COLUMNS as readonly string[]).includes(c),
    );
    if (allKnown) result.columnsVisible = cols as AppConfig['columnsVisible'];
  }

  // uiVisibility — per-field boolean override.
  if (o.uiVisibility && typeof o.uiVisibility === 'object') {
    const uv = o.uiVisibility as Record<string, unknown>;
    for (const k of UI_VISIBILITY_KEYS) {
      if (typeof uv[k] === 'boolean') result.uiVisibility[k] = uv[k] as boolean;
    }
  }

  // IF-26-01 — rss: enabled flag + actions array. Both fall back to the
  // base value when the override is malformed rather than throwing (a bad
  // override must never brick the app).
  if (o.rss && typeof o.rss === 'object') {
    const rss = o.rss as Record<string, unknown>;
    if (typeof rss.enabled === 'boolean') result.rss.enabled = rss.enabled;
    if (Array.isArray(rss.actions)) {
      // Filter unknown action strings — be lenient with typos.
      const filtered = rss.actions.filter(
        (a): a is AuditAction => typeof a === 'string' && (AUDIT_ACTIONS as readonly string[]).includes(a),
      );
      // Only override when at least one valid action survives; otherwise the
      // user almost certainly mistyped the entire list and the default is
      // safer than an empty feed.
      if (filtered.length > 0) result.rss.actions = filtered;
    }
  }

  return result;
}
