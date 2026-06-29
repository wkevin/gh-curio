'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  createTag,
  writeTagNote,
  deleteTag as deleteTagStore,
  stripTagFromRepos,
  listTagNotes,
  getTagNote,
} from '@/lib/tag-store';
import { suggestTags, type SuggestResult } from '@/lib/llm';
import { getRepo } from '@/lib/repo-store';
import { runScraper } from '@/lib/scraper';
import type { Dimension } from '@/lib/path';

/**
 * Server Actions for tag lifecycle. Mirrors the `repos.ts` shape: queries as
 * actions, mutations with `revalidatePath`.
 */

const DimensionSchema = z.enum(['shape', 'modality', 'task', 'domain-app']);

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

  throw new Error('Either `slug` or `url` is required');
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Add tag                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

const AddTagInput = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'slug must be kebab-case, start alphanumeric'),
  dimension: DimensionSchema,
  name: z.string().min(1),
  parent: z.string().nullable().optional(),
  description: z.string().optional(),
});

export async function addTagAction(input: z.infer<typeof AddTagInput>) {
  const parsed = AddTagInput.parse(input);
  const tag = await createTag({
    slug: parsed.slug,
    dimension: parsed.dimension,
    name: parsed.name,
    parent: parsed.parent ?? null,
    description: parsed.description,
  });
  revalidatePath('/tags');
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
  revalidatePath('/tags');
  revalidatePath(`/tags/${dimension}/${slug}`);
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
  const { dimension, slug, cascade } = DeleteTagInput.parse(input);
  if (cascade) {
    await stripTagFromRepos(dimension, slug);
  }
  await deleteTagStore(dimension, slug);
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath('/tags');
  revalidatePath(`/tags/${dimension}/${slug}`);
}
