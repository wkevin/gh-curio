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
import { recordAudit } from "@/lib/audit-log";
import { getUiVisibility } from "@/lib/ui-visibility";
import { requirePermission } from "@/lib/permissions";

/**
 * Server Actions for tag lifecycle. Mirrors the `repos.ts` shape: queries as
 * actions, mutations with `revalidatePath`.
 */

const DimensionSchema = z.enum(["shape", "modality", "task", "domain", "industry"]);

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
  // IF-15-01 polish 步 4: no `parent` to forward — the slug's first
  // segment IS the parent (path-style). `createTag` derives it.
  const tag = await createTag({
    slug: parsed.slug,
    dimension: parsed.dimension,
    name_i18n: parsed.name_i18n as Record<string, string> | undefined,
    description: parsed.description,
  });
  revalidatePath("/tags");
  revalidatePath(`/tags/${tag.dimension}/${tag.slug}`);
  recordAudit('addTag', { slug: `${tag.dimension}:${tag.slug}` });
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
  recordAudit('updateTagNote', { slug: `${dimension}:${slug}`, fields: ['body'] });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Move tag (M11-T6 drag-and-drop → IF-15-01 步 4: rename-to-move)           */
/* ────────────────────────────────────────────────────────────────────────── */

const MoveTagInput = z.object({
  dimension: DimensionSchema,
  /** Slug of the tag being moved. The client computes the destination
   *  slug (`${targetParentSlug}/${leafSegment}` for attach, or just
   *  the leaf segment for detach) so the server can do a single slug
   *  rename + descendant cascade. */
  slug: z.string().min(1),
  /** New parent slug, or `null` to detach (move to root). The client
   *  must construct `newSlug = newParent ? \`${newParent}/${leaf}\` : leaf`. */
  newParent: z.string().min(1).nullable(),
});

/**
 * Server action backing the drag-and-drop reparenting UI in
 * `components/taxonomy-manager.tsx`. The client validates the move
 * via `validateTagMove` for snappy feedback, but we re-run the same
 * validation here as defense in depth — a tampered client must not
 * be able to create cycles or violate the depth limit.
 *
 * IF-15-01 步 4 semantic change: instead of mutating a `parent` field,
 * we rewrite the moving tag's slug (`a` dropped onto `b` becomes
 * `b/a`) and let `updateTag` cascade child slugs. The descendant
 * cascade (`a/x/y` → `b/x/y`) is automatic via the slug prefix scan.
 */
export async function moveTagAction(input: z.infer<typeof MoveTagInput>) {
  const { dimension, slug, newParent } = MoveTagInput.parse(input);
  const taxonomy = await loadTaxonomy();
  const result = validateTagMove(
    { dimension, slug },
    newParent == null ? null : { dimension, slug: newParent },
    taxonomy.tags,
  );
  if (!result.ok) {
    throw new Error(result.error);
  }
  // Short-circuit on no-op: avoid touching taxonomy.yml and the tag
  // note when the user drops a tag onto the slot it already occupies.
  const moving = taxonomy.tags.find((t) => t.dimension === dimension && t.slug === slug);
  if (!moving) {
    throw new Error(`Tag 不存在：${dimension}:${slug}`);
  }
  const leaf = slug.includes("/") ? slug.slice(slug.lastIndexOf("/") + 1) : slug;
  const newSlug = newParent == null ? leaf : `${newParent}/${leaf}`;
  // IF-15-01 步 4: same-parent case is a no-op; without a stored
  // `parent` field, comparing derived-from-slug to newParent is the
  // canonical check.
  const currentParent = slug.includes("/") ? slug.slice(0, slug.indexOf("/")) : null;
  if (currentParent === (newParent ?? null)) {
    return moving;
  }
  const updated = await updateTagStore(dimension, slug, { slug: newSlug });
  revalidatePath("/tags");
  revalidatePath(`/tags/${dimension}/${updated.slug}`);
  revalidatePath("/");
  revalidatePath("/repos");
  recordAudit('moveTag', { slug: `${dimension}:${slug}`, fields: [`→ ${updated.slug}`] });
  return updated;
}

/**
 * @deprecated Use `moveTagAction` instead. Kept as an alias for the
 *  drag-and-drop consumer so the rename can be a single atomic change.
 *  Will be removed after `taxonomy-manager.tsx` is migrated to
 *  `moveTagAction` directly.
 */
export const updateTagParentAction = moveTagAction;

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
  recordAudit('deleteTag', { slug: `${dimension}:${slug}`, fields: cascade ? ['cascade'] : undefined });
}
