'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  addTagFavorite,
  deleteTagFavorite,
  renameTagFavorite,
  reorderTagFavorites,
  updateTagFavoriteTagsAndOperators,
  type TagFavorite,
} from '@/lib/tag-favorites-store';
import { friendlyActionError } from '@/lib/friendly-error';
import { requirePermission } from '@/lib/permissions';
import { getUiVisibility } from '@/lib/ui-visibility';

/**
 * Server actions for tag favorites.
 *
 * The previous `server/actions/views.ts` was renamed to make the
 * user-facing label (`视图 / Views → tag 收藏 / Tag Favorites`) the
 * source of truth across UI / storage / i18n / URL param. The wire
 * shape (each action's input Zod schema) is unchanged so that any
 * in-flight client request to the old action continues to round-trip
 * through the same validation, only the function names moved.
 *
 * Permission gate: every action still calls
 * `requirePermission(getUiVisibility(), 'canEditRepoTags')`. The
 * dedicated `canManageFavorites` flag doesn't exist yet (and views
 * are user-pref territory, not destructive — same gate as tag edits
 * is appropriate in this single-user app).
 */

const DIMENSIONS = ['shape', 'modality', 'task', 'domain', 'industry'] as const;
const TAG_MODES = ['include', 'only', 'exclude'] as const;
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

const AddFavoriteSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(64),
  tags: z
    .array(
      z.object({
        dim: z.enum(DIMENSIONS),
        slug: z.string().min(1),
        mode: z
          .enum(TAG_MODES)
          .transform((m): 'include' | 'exclude' => (m === 'only' ? 'include' : m)),
      }),
    )
    .max(64),
  view: z.enum(VIEW_MODES),
  sort: z.object({
    by: z.enum(SORT_FIELDS),
    order: z.enum(SORT_ORDERS),
  }),
  // Optional per-dim include operator; missing ⇒ all-OR (the
  // historical default).
  operators: z.record(z.enum(DIMENSIONS), z.enum(DIM_OPERATORS)).optional(),
});

const DeleteFavoriteSchema = z.object({
  id: z.string().min(1),
});

const RenameFavoriteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
});

export type AddTagFavoriteInput = z.infer<typeof AddFavoriteSchema>;
export type DeleteTagFavoriteInput = z.infer<typeof DeleteFavoriteSchema>;
export type RenameTagFavoriteInput = z.infer<typeof RenameFavoriteSchema>;

const UpdateFavoriteTagsSchema = z.object({
  id: z.string().min(1).max(64),
  tags: z
    .array(
      z.object({
        dim: z.enum(DIMENSIONS),
        slug: z.string().min(1),
        mode: z
          .enum(TAG_MODES)
          .transform((m): 'include' | 'exclude' => (m === 'only' ? 'include' : m)),
      }),
    )
    .max(64),
  /**
   * Optional per-dim include operator. Missing ⇒ keep whatever the
   * favorite already had (the server updates only the fields the
   * caller sends). Tag-list edit + operator flip usually go
   * together; the form keeps them coupled.
   */
  operators: z.record(z.enum(DIMENSIONS), z.enum(DIM_OPERATORS)).optional(),
});
export type UpdateTagFavoriteTagsInput = z.infer<typeof UpdateFavoriteTagsSchema>;

/**
 * Add a new tag favorite. The id is generated client-side (so
 * re-renders during the network round-trip are deterministic); the
 * server validates + writes. On collision (id or name) the action
 * throws a friendly `LlmUserError`-shaped message.
 *
 * `revalidatePath('/')` so the chip strip re-renders with the new
 * entry without a hard reload.
 */
export async function addTagFavoriteAction(input: AddTagFavoriteInput): Promise<TagFavorite[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags'); // favorites are user-pref; same gate as tag edits
  const parsed = AddFavoriteSchema.parse(input);
  try {
    const next = await addTagFavorite({
      ...parsed,
      createdAt: Date.now(),
    });
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

export async function deleteTagFavoriteAction(input: DeleteTagFavoriteInput): Promise<TagFavorite[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = DeleteFavoriteSchema.parse(input);
  try {
    const next = await deleteTagFavorite(parsed.id);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

export async function renameTagFavoriteAction(input: RenameTagFavoriteInput): Promise<TagFavorite[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = RenameFavoriteSchema.parse(input);
  try {
    const next = await renameTagFavorite(parsed.id, parsed.name);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

/**
 * Replace a favorite's `tags[]`. Preserves `name`, `view`, `sort`.
 * Caller (TagFavoritesBar edit mode) is responsible for filtering
 * the tag list against taxonomy / dependency-rule hidden dims before
 * sending — this action does not re-validate so the round-trip stays
 * a simple list-replace.
 *
 * Also accepts an optional `operators` map; when supplied, both
 * `tags` and `operators` are replaced atomically via
 * `updateTagFavoriteTagsAndOperators`. Omitting `operators` keeps the
 * favorite's stored operator map unchanged (so old edit-only flows
 * still work).
 */
export async function updateTagFavoriteTagsAction(
  input: UpdateTagFavoriteTagsInput,
): Promise<TagFavorite[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = UpdateFavoriteTagsSchema.parse(input);
  try {
    const next = await updateTagFavoriteTagsAndOperators(
      parsed.id,
      parsed.tags,
      parsed.operators,
    );
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

const ReorderFavoritesSchema = z.object({
  orderedIds: z.array(z.string().min(1)).max(256),
});
export type ReorderTagFavoritesInput = z.infer<typeof ReorderFavoritesSchema>;

/** Persist a new order for the server (admin) favorites. */
export async function reorderTagFavoritesAction(input: ReorderTagFavoritesInput): Promise<TagFavorite[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = ReorderFavoritesSchema.parse(input);
  try {
    const next = await reorderTagFavorites(parsed.orderedIds);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}
