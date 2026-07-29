'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  addTagPreset,
  deleteTagPreset,
  renameTagPreset,
  reorderTagPresets,
  updateTagPresetTags,
  updateTagPresetTagsAndOperators,
  type RepoPreset,
  type TagEntry,
} from '@/lib/tag-presets-store';
import { friendlyActionError } from '@/lib/friendly-error';
import { requirePermission } from '@/lib/permissions';
import { getUiVisibility } from '@/lib/ui-visibility';

/**
 * UC-05-04 — server actions for tag presets.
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
  // IF-23-01 / UC-20-01 — optional per-dim include operator; missing ⇒
  // all-OR (the historical default).
  operators: z.record(z.enum(DIMENSIONS), z.enum(DIM_OPERATORS)).optional(),
});

const DeleteViewSchema = z.object({
  id: z.string().min(1),
});

const RenameViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
});

export type AddTagPresetInput = z.infer<typeof AddViewSchema>;
export type DeleteTagPresetInput = z.infer<typeof DeleteViewSchema>;
export type RenameTagPresetInput = z.infer<typeof RenameViewSchema>;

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
  /**
   * IF-23-01 / UC-20-01 — optional per-dim include operator. Missing
   * ⇒ keep whatever the preset already had (the server updates only the
   * fields the caller sends). Taglist edit + operator flip usually go
   * together; the form keeps them coupled.
   */
  operators: z.record(z.enum(DIMENSIONS), z.enum(DIM_OPERATORS)).optional(),
});
export type UpdateTagPresetTagsInput = z.infer<typeof UpdateViewTagsSchema>;

/**
 * Add a new tag preset. The id is generated client-side (so re-renders
 * during the network round-trip are deterministic); the server validates
 * + writes. On collision (id or name) the action throws a friendly
 * `LlmUserError`-shaped message.
 *
 * `revalidatePath('/')` so the dropdown re-renders with the new entry
 * without a hard reload. The user's NEXT click on the dropdown will
 * then include the new view.
 */
export async function addTagPresetAction(input: AddTagPresetInput): Promise<RepoPreset[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags'); // views are user-pref; same gate as tag edits
  const parsed = AddViewSchema.parse(input);
  try {
    const next = await addTagPreset({
      ...parsed,
      createdAt: Date.now(),
    });
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

export async function deleteTagPresetAction(input: DeleteTagPresetInput): Promise<RepoPreset[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = DeleteViewSchema.parse(input);
  try {
    const next = await deleteTagPreset(parsed.id);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}

export async function renameTagPresetAction(input: RenameTagPresetInput): Promise<RepoPreset[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = RenameViewSchema.parse(input);
  try {
    const next = await renameTagPreset(parsed.id, parsed.name);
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
 *
 * IF-23-01 / UC-20-01 — also accepts an optional `operators` map;
 * when supplied, both `tags` and `operators` are replaced atomically via
 * `updateTagPresetTagsAndOperators`. Omitting `operators` keeps the
 * preset's stored operator map unchanged (so old edit-only flows still
 * work).
 */
export async function updateTagPresetTagsAction(
  input: UpdateTagPresetTagsInput,
): Promise<RepoPreset[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = UpdateViewTagsSchema.parse(input);
  try {
    const next = await updateTagPresetTagsAndOperators(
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

const ReorderViewsSchema = z.object({
  orderedIds: z.array(z.string().min(1)).max(256),
});
export type ReorderTagPresetsInput = z.infer<typeof ReorderViewsSchema>;

/** UC-05-04 优化升级 — persist a new order for the server (admin) views. */
export async function reorderTagPresetsAction(input: ReorderTagPresetsInput): Promise<RepoPreset[]> {
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const parsed = ReorderViewsSchema.parse(input);
  try {
    const next = await reorderTagPresets(parsed.orderedIds);
    revalidatePath('/');
    return next;
  } catch (err) {
    throw friendlyActionError(err);
  }
}