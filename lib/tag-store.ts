import fs from 'node:fs/promises';
import path from 'node:path';
import {
  atomicWrite,
  parseTagMd,
  readFileOrNull,
  serializeTagMd,
  type TagFrontmatter,
} from './frontmatter';
import { withFileLock } from './lock';
import { childLogger } from './logger';

/** Module-scoped pino child logger for tag-store events. */
const tagStoreLog = childLogger('tag-store');
import { tagAbsolutePath, type Dimension } from './path';
import {
  loadTaxonomy,
  clearTaxonomyCache,
  addTag as addTagToTaxonomy,
  removeTag as removeTagFromTaxonomy,
  type Tag,
  type NewTagInput,
} from './taxonomy';

/**
 * CRUD for per-tag MD files (the "tag notes" feature).
 *
 * Two storage locations cooperate:
 * - `data/taxonomy.yml` — the canonical tag definitions (slug, dimension, name, parent, …).
 * - `content/tags/<dim>/<slug>.md` — per-tag frontmatter + the user's study note body.
 *
 * `addTag` / `deleteTag` write BOTH locations. Note-only edits (`writeTagNote`)
 * only touch the MD file. Removing a tag does NOT touch repos that reference
 * it — the caller is responsible for any cascading cleanup.
 */

export interface TagNote {
  meta: Tag;
  body: string;
}

export interface TagListEntry {
  dimension: Dimension;
  slug: string;
  name: string;
  /** Multi-locale display names. `zh` is the primary / fallback locale. */
  name_i18n: Tag['name_i18n'];
  hasNote: boolean;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  List                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

export async function listTagNotes(dimension?: Dimension): Promise<TagListEntry[]> {
  const t = await loadTaxonomy();
  const tags = dimension ? t.tags.filter((tag) => tag.dimension === dimension) : t.tags;
  const entries: TagListEntry[] = [];
  for (const tag of tags) {
    const abs = tagAbsolutePath(tag.dimension, tag.slug);
    const raw = await readFileOrNull(abs);
    entries.push({
      dimension: tag.dimension,
      slug: tag.slug,
      name: tag.name,
      name_i18n: tag.name_i18n,
      hasNote: raw != null && raw.trim().length > 0,
    });
  }
  return entries;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Get                                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Read a single tag's note MD. Returns `null` if the tag does not exist in
 * `data/taxonomy.yml` (the source of truth). Returns `{ meta, body: '' }`
 * when the tag exists but the note file is missing or corrupt — this lets
 * the editor open with an empty body without a special "create" path.
 *
 * @param dimension  One of `'shape' | 'modality' | 'task' | 'domain-app'`.
 * @param slug       Kebab-case slug as defined in `data/taxonomy.yml`.
 *
 * @example
 *   const note = await getTagNote('task', 'embedding');
 *   if (!note) {
 *     // Tag is not in the taxonomy — caller decides (404, redirect, etc.)
 *     return notFound();
 *   }
 *   return <TagNoteEditor initial={note.body} meta={note.meta} />;
 */
export async function getTagNote(dimension: Dimension, slug: string): Promise<TagNote | null> {
  const t = await loadTaxonomy();
  const tag = t.tags.find((x) => x.dimension === dimension && x.slug === slug);
  if (!tag) return null;
  const abs = tagAbsolutePath(dimension, slug);
  const raw = await readFileOrNull(abs);
  if (raw == null) {
    // No note yet — return an empty body so the editor has something to render.
    return { meta: tag, body: '' };
  }
  const parsed = parseTagMd(raw, abs);
  if (!parsed.ok) {
    tagStoreLog.warn(
      { dimension, slug, err: parsed.error.message },
      'corrupt tag note',
    );
    return { meta: tag, body: '' };
  }
  return { meta: tag, body: parsed.content };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Write                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Write the body of a tag's note MD. Creates the file if it doesn't exist.
 * The frontmatter (`slug` / `dimension` / `name`) is regenerated from the
 * taxonomy on every write so it stays in sync with `data/taxonomy.yml`.
 *
 * Throws if `(dimension, slug)` is not in the taxonomy (prevents orphan
 * tag files). All writes go through `withFileLock` for cross-process safety.
 *
 * @example
 *   // From `updateTagNoteAction` (server/actions/tags.ts):
 *   await writeTagNote('task', 'embedding', newBody);
 *
 *   // Backing file is at:
 *   //   $USER_ROOT/tags/task/embedding.md
 */
export async function writeTagNote(dimension: Dimension, slug: string, body: string): Promise<void> {
  const tag = await ensureTag(dimension, slug);
  const abs = tagAbsolutePath(dimension, slug);
  await withFileLock(abs, async () => {
    const fm: TagFrontmatter = {
      slug: tag.slug,
      dimension: tag.dimension,
      name: tag.name,
      name_i18n: tag.name_i18n,
    };
    await atomicWrite(abs, serializeTagMd(fm, body));
  });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Create (adds to taxonomy + creates empty MD if missing)                   */
/* ────────────────────────────────────────────────────────────────────────── */

export async function createTag(input: NewTagInput): Promise<Tag> {
  // 1. Register in taxonomy.yml
  const tag = await addTagToTaxonomy(input);

  // 2. Ensure an empty MD file exists (so editors and the list view have something).
  const abs = tagAbsolutePath(tag.dimension, tag.slug);
  const existing = await readFileOrNull(abs);
  if (existing == null) {
    const fm: TagFrontmatter = {
      slug: tag.slug,
      dimension: tag.dimension,
      name: tag.name,
      name_i18n: tag.name_i18n,
    };
    await atomicWrite(abs, serializeTagMd(fm, ''));
  }
  clearTaxonomyCache(); // safety
  return tag;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Delete (removes from taxonomy + deletes MD)                               */
/* ────────────────────────────────────────────────────────────────────────── */

export async function deleteTag(dimension: Dimension, slug: string): Promise<void> {
  // 1. Remove the MD file first (less critical; can be restored from git).
  const abs = tagAbsolutePath(dimension, slug);
  await withFileLock(abs, async () => {
    const raw = await readFileOrNull(abs);
    if (raw != null) {
      try {
        await fs.unlink(abs);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
  });
  // 2. Remove from taxonomy (this validates no children reference it).
  await removeTagFromTaxonomy(dimension, slug);
  clearTaxonomyCache();
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Reference cleanup (remove dangling tag refs from repo frontmatters)      */
/* ────────────────────────────────────────────────────────────────────────── */

import { listRepos, patchRepo, type RepoPatch } from './repo-store';

/**
 * Walk every repo and remove a tag reference from its frontmatter. This is a
 * best-effort cleanup: any repo that fails to read is skipped silently. Used
 * after deleting a tag, so the table doesn't show orphan chips.
 */
export async function stripTagFromRepos(dimension: Dimension, slug: string): Promise<{
  scanned: number;
  updated: number;
}> {
  const repos = await listRepos();
  let updated = 0;
  for (const summary of repos) {
    const dimKey: keyof TagBucketsCompat =
      dimension === 'domain-app' ? 'domain-app' : (dimension as keyof TagBucketsCompat);
    const current = summary.tags[dimKey] ?? [];
    if (!current.includes(slug)) continue;
    const next = current.filter((s) => s !== slug);
    try {
      const patch: RepoPatch = { tags: { ...summary.tags, [dimKey]: next } };
      await patchRepo(summary.slug, patch);
      updated++;
    } catch (err) {
      tagStoreLog.warn(
        {
          dimension,
          slug,
          repo: summary.slug,
          err: (err as Error).message,
        },
        'failed to strip tag from repo',
      );
    }
  }
  return { scanned: repos.length, updated };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

type TagBucketsCompat = { shape: string[]; modality: string[]; task: string[]; 'domain-app': string[] };

/**
 * Throw if the (dimension, slug) does not exist in taxonomy. Used as a guard
 * before writing a note to prevent creating orphan tag files.
 */
async function ensureTag(dimension: Dimension, slug: string): Promise<Tag> {
  const t = await loadTaxonomy();
  const tag = t.tags.find((x) => x.dimension === dimension && x.slug === slug);
  if (!tag) throw new Error(`Unknown tag: ${dimension}:${slug}`);
  return tag;
}

// Re-export the parse helper to make it part of the public API.
export { parseTagMd };
