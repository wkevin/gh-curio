"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createTag,
  updateTag as updateTagStore,
  writeTagNote,
  deleteTag as deleteTagStore,
  stripTagFromRepos,
  listTagNotes,
  getTagNote,
} from "@/lib/tag-store";
import { suggestTags, type SuggestResult } from "@/lib/llm";
import { getRepo } from "@/lib/repo-store";
import { runScraper } from "@/lib/scraper";
import { loadTaxonomy } from "@/lib/taxonomy";
import { validateTagMove } from "@/lib/taxonomy-move";
import type { Dimension } from "@/lib/path";
import { validatePathStyleSlug } from "@/lib/taxonomy";
import { getUiVisibility } from "@/lib/ui-visibility";
import { requirePermission } from "@/lib/permissions";

/**
 * Server Actions for tag lifecycle. Mirrors the `repos.ts` shape: queries as
 * actions, mutations with `revalidatePath`.
 */

const DimensionSchema = z.enum(["shape", "modality", "task", "domain-app"]);

/* ────────────────────────────────────────────────────────────────────────── */
/*  Queries                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

export async function listTagNotesAction(dimension?: Dimension) {
  return listTagNotes(dimension);
}

export async function getTagNoteAction(dimension: Dimension, slug: string) {
  return getTagNote(dimension, slug);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Suggest tags (re-use the LLM with existing or new repo)                   */
/* ────────────────────────────────────────────────────────────────────────── */

const SuggestInput = z.object({
  slug: z.string().optional(),
  url: z.string().optional(),
});

export async function suggestTagsAction(
  input: z.infer<typeof SuggestInput>,
): Promise<SuggestResult> {
  const { slug, url } = SuggestInput.parse(input);

  if (slug) {
    const doc = await getRepo(slug);
    if (!doc) throw new Error(`Repo not found: ${slug}`);
    return suggestTags({
      readme: doc.body, // body may include README excerpts the user pasted
      topics: [],
      language: doc.language,
      description: doc.description,
    });
  }

  if (url) {
    const meta = await runScraper(url);
    return suggestTags({
      readme: meta.readme,
      topics: meta.topics,
      language: meta.language,
      description: meta.description,
    });
  }

  throw new Error("Either `slug` or `url` is required");
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Add tag                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

const AddTagInput = z.object({
  slug: z.string().min(1),
  dimension: DimensionSchema,
  /** Multi-locale display names. `zh` is recommended; `en` is optional.
   *  At least one locale must be present (validated downstream in
   *  `lib/tag-store.ts:createTag` / `lib/taxonomy.ts:normalizeNameI18nInput`). */
  name_i18n: z
    .object({
      zh: z.string().min(1).optional(),
      en: z.string().min(1).optional(),
    })
    .catchall(z.string())
    .optional(),
  /** @deprecated use `name_i18n.zh` instead. Kept for legacy callers. */
  name: z.string().min(1).optional(),
  parent: z.string().nullable().optional(),
  description: z.string().optional(),
});

export async function addTagAction(input: z.infer<typeof AddTagInput>) {
  // M13-T1: server-side gate on `canAddTag`. The TaxonomyManager's
  // AddTagForm hides when `canAddTag=false`, but a tampered client could
  // still POST to this action — the guard stops the write before disk.
  await requirePermission(getUiVisibility(), "canAddTag");
  const parsed = AddTagInput.parse(input);
  // Reject malformed slugs at the action boundary so callers see a
  // friendly message before any fs work. The taxonomy store re-validates
  // as a defense-in-depth check; the action layer is the one the test
  // suite actually exercises, and it's also the one the front-end calls.
  const slugError = validatePathStyleSlug(parsed.slug);
  if (slugError) {
    throw new Error(slugError);
  }
  const tag = await createTag({
    slug: parsed.slug,
    dimension: parsed.dimension,
    name_i18n: parsed.name_i18n as Record<string, string> | undefined,
    name: parsed.name,
    parent: parsed.parent ?? null,
    description: parsed.description,
  });
  revalidatePath("/tags");
  revalidatePath(`/tags/${tag.dimension}/${tag.slug}`);
  return tag;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Edit tag note                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

const UpdateNoteInput = z.object({
  dimension: DimensionSchema,
  slug: z.string().min(1),
  body: z.string(),
});

export async function updateTagNoteAction(input: z.infer<typeof UpdateNoteInput>) {
  const { dimension, slug, body } = UpdateNoteInput.parse(input);
  await writeTagNote(dimension, slug, body);
  revalidatePath("/tags");
  revalidatePath(`/tags/${dimension}/${slug}`);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Update tag parent (M11-T6 drag-and-drop)                                  */
/* ────────────────────────────────────────────────────────────────────────── */

const UpdateTagParentInput = z.object({
  dimension: DimensionSchema,
  /** Slug of the tag being moved. */
  slug: z.string().min(1),
  /** New parent slug, or `null` to detach (move to root). */
  parent: z.string().min(1).nullable(),
});

/**
 * Server action backing the drag-and-drop reparenting UI in
 * `components/taxonomy-manager.tsx`. The client validates the move
 * via `validateTagMove` for snappy feedback, but we re-run the same
 * validation here as defense in depth — a tampered client must not
 * be able to create cycles or violate the depth limit.
 */
export async function updateTagParentAction(input: z.infer<typeof UpdateTagParentInput>) {
  const { dimension, slug, parent } = UpdateTagParentInput.parse(input);
  const taxonomy = await loadTaxonomy();
  const result = validateTagMove(
    { dimension, slug },
    parent == null ? null : { dimension, slug: parent },
    taxonomy.tags,
  );
  if (!result.ok) {
    throw new Error(result.error);
  }
  // Short-circuit on no-op: avoid touching taxonomy.yml and the tag
  // note when the user drops a tag onto the slot it already occupies
  // (e.g. dropping `app` onto the root of the same dimension).
  const moving = taxonomy.tags.find((t) => t.dimension === dimension && t.slug === slug);
  if (!moving) {
    throw new Error(`Tag 不存在：${dimension}:${slug}`);
  }
  if ((moving.parent ?? null) === (parent ?? null)) {
    return moving;
  }
  const updated = await updateTagStore(dimension, slug, { parent });
  revalidatePath("/tags");
  revalidatePath(`/tags/${dimension}/${updated.slug}`);
  revalidatePath("/");
  revalidatePath("/repos");
  return updated;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Delete tag                                                                */
/* ────────────────────────────────────────────────────────────────────────── */

const DeleteTagInput = z.object({
  dimension: DimensionSchema,
  slug: z.string().min(1),
  cascade: z.boolean().default(true), // also strip from all repos
});

export async function deleteTagAction(input: z.infer<typeof DeleteTagInput>) {
  // M13-T1: server-side gate on `canDeleteTag`. DeleteTagButton hides on
  // the tag detail page when `canDeleteTag=false`; this stops a tampered
  // client from reaching the cascade strip + delete anyway.
  await requirePermission(getUiVisibility(), "canDeleteTag");
  const { dimension, slug, cascade } = DeleteTagInput.parse(input);
  if (cascade) {
    await stripTagFromRepos(dimension, slug);
  }
  await deleteTagStore(dimension, slug);
  revalidatePath("/");
  revalidatePath("/repos");
  revalidatePath("/tags");
  revalidatePath(`/tags/${dimension}/${slug}`);
}
