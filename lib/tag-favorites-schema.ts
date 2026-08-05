import { z } from 'zod';

/**
 * Saved-tag-favorite schema — shared by the two tag-favorite stores.
 *
 * The previous name `RepoPreset` ("tag preset / view") was renamed to
 * `TagFavorite` to match the user-facing label "tag 收藏" (zh) /
 * "Tag Favorites" (en). The shape is unchanged from the prior schema;
 * only the type identifier moved.
 *
 * This module is intentionally pure (only imports `zod`, no `node:fs` / no
 * `next` server APIs) so it can be imported from BOTH:
 *   - `lib/tag-favorites-store.ts` — server-stored admin favorites
 *     ($USER_ROOT/tag-favorites.json)
 *   - `lib/local-tag-favorites.ts` — browser-local user favorites
 *     (localStorage)
 *
 * Keeping one source of truth for the shape guarantees a `TagFavorite`
 * serialized by one store round-trips through the other.
 */

// ────────────────────────────────────────────────────────────────────────────
// Enums
// ────────────────────────────────────────────────────────────────────────────

const DIMENSIONS = ['shape', 'modality', 'task', 'domain', 'industry'] as const;
// The `only` mode was removed. We still ACCEPT it in persisted
// favorites for backward compatibility, migrating it to `include` on read.
const TAG_MODES = ['include', 'only', 'exclude'] as const;
// Per-dim include operator. Missing or empty in the persisted preset
// means "all OR" (the historical default), so old favorites load unchanged.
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
  // Migrate the legacy `only` mode to `include` so old persisted
  // favorites load without a 3-state ↔ 4-state mismatch.
  mode: z
    .enum(TAG_MODES)
    .transform((m): 'include' | 'exclude' => (m === 'only' ? 'include' : m)),
});

export const TagFavoriteSchema = z.object({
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
   * Per-dim include operator. Optional so old favorites (saved before
   * the feature) round-trip without a schema bump; missing ⇒ all OR
   * (the historical default). Sparse map: only dims set to non-default
   * (`AND`) need to be present.
   */
  operators: z
    .record(z.enum(DIMENSIONS), z.enum(DIM_OPERATORS))
    .optional(),
});

export const TagFavoritesFileSchema = z.object({
  favorites: z.array(TagFavoriteSchema),
});

export type TagFavorite = z.infer<typeof TagFavoriteSchema>;
export type TagEntry = z.infer<typeof TagEntrySchema>;
export type FavoriteOperator = 'OR' | 'AND';
