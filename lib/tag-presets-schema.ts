import { z } from 'zod';

/**
 * Saved-view schema — shared by the two view stores (IF-04-05 / IF-04-13).
 *
 * This module is intentionally pure (only imports `zod`, no `node:fs` / no
 * `next` server APIs) so it can be imported from BOTH:
 *   - `lib/tag-presets-store.ts` — server-stored admin views ($USER_ROOT/tag-presets.json)
 *   - `lib/local-tag-presets.ts` — browser-local user views (localStorage)
 *
 * Keeping one source of truth for the shape guarantees a `RepoPreset`
 * serialized by one store round-trips through the other (UC-05-04 renders
 * both in the same `<ViewsPanel>` and dedups by id).
 */

// ────────────────────────────────────────────────────────────────────────────
// Enums
// ────────────────────────────────────────────────────────────────────────────

const DIMENSIONS = ['shape', 'modality', 'task', 'domain', 'industry'] as const;
// UC-13-03 — the `only` mode was removed. We still ACCEPT it in persisted
// views for backward compatibility, migrating it to `include` on read.
const TAG_MODES = ['include', 'only', 'exclude'] as const;
// IF-23-01 / UC-20-01 — per-dim include operator. Missing or empty in the
// persisted preset means "all OR" (the historical default), so old presets
// load unchanged.
const DIM_OPERATORS = ['OR', 'AND'] as const;
const VIEW_MODES = ['card', 'list'] as const;
const SORT_FIELDS = [
  'fetchedAt',
  'createdAt',
  'stars',
  'forks',
  'size',
  'name',
  'language',
  'license',
] as const;
const SORT_ORDERS = ['asc', 'desc'] as const;

// ────────────────────────────────────────────────────────────────────────────
// Schema
// ────────────────────────────────────────────────────────────────────────────

export const TagEntrySchema = z.object({
  dim: z.enum(DIMENSIONS),
  slug: z.string().min(1),
  // Migrate the legacy `only` mode to `include` (UC-13-03) so old persisted
  // views load without a 3-state ↔ 4-state mismatch.
  mode: z
    .enum(TAG_MODES)
    .transform((m): 'include' | 'exclude' => (m === 'only' ? 'include' : m)),
});

export const RepoPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  tags: z.array(TagEntrySchema),
  view: z.enum(VIEW_MODES),
  sort: z.object({
    by: z.enum(SORT_FIELDS),
    order: z.enum(SORT_ORDERS),
  }),
  createdAt: z.number().int(),
  /**
   * IF-23-01 / UC-20-01 — per-dim include operator. Optional so old presets
   * (saved before the feature) round-trip without a schema bump; missing
   * ⇒ all OR (the historical default). Sparse map: only dims set to
   * non-default (`AND`) need to be present.
   */
  operators: z
    .record(z.enum(DIMENSIONS), z.enum(DIM_OPERATORS))
    .optional(),
});

export const RepoPresetsFileSchema = z.object({
  presets: z.array(RepoPresetSchema),
});

export type RepoPreset = z.infer<typeof RepoPresetSchema>;
export type TagEntry = z.infer<typeof TagEntrySchema>;
/** IF-23-01 / UC-20-01 — the literal operator type used by `RepoPreset.operators`. */
export type PresetOperator = 'OR' | 'AND';
