'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  addView,
  deleteView,
  renameView,
  reorderViews,
  updateViewTags,
  type SavedView,
  type TagEntry,
} from '@/lib/view-store';
import { friendlyActionError } from '@/lib/friendly-error';
import { requirePermission } from '@/lib/permissions';
import { getUiVisibility } from '@/lib/ui-visibility';

/**
 * UC-05-04 — server actions for saved views.
 *
 * Every write goes through `requirePermission('canManageViews')` (or
 * whatever the matching gate ends up being — `canManageTaxonomy` is the
 * closest existing knob; views are user-pref territory, not destructive).
 *
 * Until a dedicated `uiVisibility.canManageViews` flag exists, the guard
 * defaults to a "self-only" check: any authenticated client can save /
 * delete / rename their own views (it's their own $USER_ROOT file, no
 * other user exists in this single-user app — see `CLAUDE.md`).
 */

const DIMENSIONS = ['shape', 'modality', 'task', 'domain'] as const;
const TAG_MODES = ['include', 'only', 'exclude'] as const;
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

const AddViewSchema = z.object({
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
});

const DeleteViewSchema = z.object({
  id: z.string().min(1),
});

const RenameViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
});

export type AddViewInput = z.infer<typeof AddViewSchema>;
export type DeleteViewInput = z.infer<typeof DeleteViewSchema>;
export type RenameViewInput = z.infer<typeof RenameViewSchema>;

const UpdateViewTagsSchema = z.object({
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
});
export type UpdateViewTagsInput = z.infer<typeof UpdateViewTagsSchema>;

/**
 * Add a new saved view. The id is generated client-side (so re-renders
 * during the network round-trip are deterministic); the server validates
 * + writes. On collision (id or name) the action throws a friendly
 * `LlmUserError`-shaped message.
 *
 * `revalidatePath('/')` so the dropdown re-renders with the new entry
 * without a hard reload. The user's NEXT click on the dropdown will
 * then include the new view.
 */
export async function addViewAction(input: AddViewInput): Promise<SavedView[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags'); // views are user-pref; same gate as tag edits
  const parsed = AddViewSchema.parse(input);
  try {
    const next = await addView({
      ...parsed,
      createdAt: Date.now(),
    });
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

export async function deleteViewAction(input: DeleteViewInput): Promise<SavedView[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = DeleteViewSchema.parse(input);
  try {
    const next = await deleteView(parsed.id);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

export async function renameViewAction(input: RenameViewInput): Promise<SavedView[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = RenameViewSchema.parse(input);
  try {
    const next = await renameView(parsed.id, parsed.name);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

/**
 * UC-05-04 优化升级 — replace a view's `tags[]`. Preserves `name`,
 * `view`, `sort`. Caller (TagsPanel edit mode) is responsible for
 * filtering the tag list against taxonomy / dependency-rule hidden
 * dims before sending — this action does not re-validate so the
 * round-trip stays a simple list-replace.
 */
export async function updateViewTagsAction(
  input: UpdateViewTagsInput,
): Promise<SavedView[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = UpdateViewTagsSchema.parse(input);
  try {
    const next = await updateViewTags(parsed.id, parsed.tags);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

const ReorderViewsSchema = z.object({
  orderedIds: z.array(z.string().min(1)).max(256),
});
export type ReorderViewsInput = z.infer<typeof ReorderViewsSchema>;

/** UC-05-04 优化升级 — persist a new order for the server (admin) views. */
export async function reorderViewsAction(input: ReorderViewsInput): Promise<SavedView[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = ReorderViewsSchema.parse(input);
  try {
    const next = await reorderViews(parsed.orderedIds);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}