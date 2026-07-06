import fs from "node:fs/promises";
import path from "node:path";
import yaml from "js-yaml";
import {
  atomicWrite,
  parseTagMd,
  readFileOrNull,
  serializeTagMd,
  type TagFrontmatter,
} from "./frontmatter";
import { withFileLock } from "./lock";
import { childLogger } from "./logger";

/** Module-scoped pino child logger for tag-store events. */
const tagStoreLog = childLogger("tag-store");
import {
  tagAbsolutePath,
  tagLegacyFlatAbsolutePath,
  taxonomyAbsolutePath,
  type Dimension,
} from "./path";
import {
  loadTaxonomy,
  clearTaxonomyCache,
  addTag as addTagToTaxonomy,
  removeTag as removeTagFromTaxonomy,
  validatePathStyleSlug,
  type Tag,
  type NewTagInput,
  type Taxonomy,
} from "./taxonomy";

/**
 * CRUD for per-tag MD files (the "tag notes" feature).
 *
 * Two storage locations cooperate:
 * - `data/taxonomy.yml` — the canonical tag definitions (slug, dimension, name, parent, …).
 * - `tags/<dim>/<slug-path>.md` — per-tag frontmatter + the user's study note body.
 *
 * M11-T4 — the on-disk path for a tag note is now path-style:
 * `foo/bar` → `tags/<dim>/foo/bar.md` (intermediate directories are
 * created on write). Old files at `tags/<dim>/<flat-slug>.md` are still
 * readable: `getTagNote` / `listTagNotes` fall back to the legacy path
 * and lazily migrate the file to the new layout. The taxonomy `slug`
 * field is **not** changed by the file move — when a `slug` is already
 * path-style (e.g. `lib/cli`), the file already lives at the new path.
 *
 * `addTag` / `deleteTag` / `updateTag` write BOTH locations. Note-only
 * edits (`writeTagNote`) only touch the MD file, but the frontmatter is
 * regenerated from the taxonomy on every write so it stays in sync.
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
  name_i18n: Tag["name_i18n"];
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
    const raw = await readTagNoteRaw(tag.dimension, tag.slug);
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
 * M11-T4 — falls back to the legacy flat path if the new path-style
 * location has no file, and lazy-migrates the file on a successful read
 * so subsequent calls hit the new path.
 *
 * @param dimension  One of `'shape' | 'modality' | 'task' | 'domain-app'`.
 * @param slug       Kebab-case path-style slug (e.g. `lib`, `lib/cli`).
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
  const raw = await readTagNoteRaw(dimension, slug);
  if (raw == null) {
    // No note yet — return an empty body so the editor has something to render.
    return { meta: tag, body: "" };
  }
  const abs = tagAbsolutePath(dimension, slug);
  const parsed = parseTagMd(raw, abs);
  if (!parsed.ok) {
    tagStoreLog.warn({ dimension, slug, err: parsed.error.message }, "corrupt tag note");
    return { meta: tag, body: "" };
  }
  return { meta: tag, body: parsed.content };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Write                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Write the body of a tag's note MD. Creates the file if it doesn't exist.
 * The frontmatter (`slug` / `dimension` / `name` / `name_i18n` /
 * `parent` / `description`) is regenerated from the taxonomy on every
 * write so it stays in sync with `data/taxonomy.yml` (M11-T4 double-write
 * contract). Intermediate directories are `mkdir -p`'d.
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
 *   //   $USER_ROOT/tags/task/embedding/sub.md   ← path-style slug
 */
export async function writeTagNote(
  dimension: Dimension,
  slug: string,
  body: string,
): Promise<void> {
  const tag = await ensureTag(dimension, slug);
  const abs = tagAbsolutePath(dimension, slug);
  await withFileLock(abs, async () => {
    const fm: TagFrontmatter = {
      slug: tag.slug,
      dimension: tag.dimension,
      name: tag.name,
      name_i18n: tag.name_i18n,
      parent: tag.parent ?? null,
      description: tag.description,
    };
    // mkdir -p for path-style slugs (`foo/bar` → `tags/<dim>/foo/`).
    await fs.mkdir(path.dirname(abs), { recursive: true });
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
  const existing = await readTagNoteRaw(tag.dimension, tag.slug);
  if (existing == null) {
    const fm: TagFrontmatter = {
      slug: tag.slug,
      dimension: tag.dimension,
      name: tag.name,
      name_i18n: tag.name_i18n,
      parent: tag.parent ?? null,
      description: tag.description,
    };
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await atomicWrite(abs, serializeTagMd(fm, ""));
  }
  clearTaxonomyCache(); // safety
  return tag;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Update (rename slug / change parent / edit fields)                        */
/* ────────────────────────────────────────────────────────────────────────── */

export interface UpdateTagInput {
  /** New slug (path-style). If different from the existing slug, the tag
   *  note file is renamed; if a parent slug change makes children
   *  inconsistent they are NOT auto-rewritten (caller's responsibility). */
  slug?: string;
  /** New display name(s). Mirrored into the tag note frontmatter. */
  name_i18n?: Tag["name_i18n"];
  /** New parent (path-style slug, or `null` to detach). */
  parent?: string | null;
  /** New description. */
  description?: string;
}

/**
 * Update an existing tag's taxonomy entry and (when the slug changes)
 * move the tag note file to its new path. All-or-nothing: taxonomy.yml
 * and the tag note are updated as a single critical section, with
 * rollback on failure.
 *
 * Used by the M11-T6 drag-and-drop / rename UI in
 * `components/taxonomy-manager.tsx`. For M11-T4 the focus is the file
 * move + double-write — server actions and tests can pass through here.
 */
export async function updateTag(
  dimension: Dimension,
  oldSlug: string,
  patch: UpdateTagInput,
): Promise<Tag> {
  const newSlug = patch.slug ?? oldSlug;
  const t = await loadTaxonomy();
  const existing = t.tags.find((x) => x.dimension === dimension && x.slug === oldSlug);
  if (!existing) {
    throw new Error(`Tag not found: ${dimension}:${oldSlug}`);
  }
  // Defensive slug validation (only when the slug is being changed)
  if (newSlug !== oldSlug) {
    const err = validatePathStyleSlug(newSlug);
    if (err) throw new Error(err);
  }
  // The note file's old + new absolute paths. When the slug is unchanged
  // both point to the same file and the rename becomes a no-op.
  const oldAbs = tagAbsolutePath(dimension, oldSlug);
  const newAbs = tagAbsolutePath(dimension, newSlug);

  // Critical section: take the file lock on the *new* path (which the
  // file will live at after the move). We then write taxonomy.yml, then
  // move the file. On failure, restore from a snapshot of the old file.
  await withFileLock(newAbs, async () => {
    // 1. Snapshot the old file (if any) so we can roll back on failure.
    const oldRaw = await readTagNoteRaw(dimension, oldSlug);
    const newExists = await readTagNoteRaw(dimension, newSlug);

    // 2. Build the new tag entry
    const newNameI18n = patch.name_i18n ?? existing.name_i18n;
    const newParent = patch.parent !== undefined ? patch.parent : existing.parent;
    const newDescription =
      patch.description !== undefined ? patch.description : existing.description;
    const updated: Tag = {
      ...existing,
      slug: newSlug,
      parent: newParent,
      name_i18n: newNameI18n,
      description: newDescription,
      name: newNameI18n.zh ?? newNameI18n.en ?? existing.name,
    };

    // 3. Update taxonomy.yml FIRST so a partial write (file moved but YAML
    //    not updated) can't leave the orphan file as the source of truth.
    //    When the slug is being renamed, also rewrite every descendant
    //    tag (and the `parent` of each) so the next `loadTaxonomy` call
    //    doesn't reject the file as orphan.
    //
    // We key the override map by the ORIGINAL (in-memory) slug so
    // `writeTaxonomyAfterReplace` can look up each entry as it walks
    // `t.tags`. The override value carries the new slug + new parent.
    interface DescendantOverride {
      originalSlug: string;
      newSlug: string;
      newParent: string | null;
    }
    const descendantOverrides: DescendantOverride[] = [];
    if (newSlug !== oldSlug) {
      const descendants = t.tags.filter(
        (tag) =>
          tag.dimension === dimension &&
          tag.slug !== oldSlug &&
          (tag.slug.startsWith(oldSlug + "/") ||
            tag.parent === oldSlug ||
            (tag.parent != null && tag.parent.startsWith(oldSlug + "/"))),
      );
      for (const tag of descendants) {
        const newTagSlug = tag.slug.replace(oldSlug, newSlug);
        const newTagParent =
          tag.parent == null
            ? null
            : tag.parent === oldSlug
              ? newSlug
              : tag.parent.replace(oldSlug, newSlug);
        descendantOverrides.push({
          originalSlug: tag.slug,
          newSlug: newTagSlug,
          newParent: newTagParent,
        });
      }
    }
    await writeTaxonomyAfterReplace(t, dimension, oldSlug, updated, descendantOverrides);

    // 4. Move the note file (if it exists). For a path-style slug change
    //    this is a real cross-directory rename; for a flat rename (where
    //    only the last segment changed) it's a same-directory rename.
    if (oldRaw != null) {
      try {
        await fs.mkdir(path.dirname(newAbs), { recursive: true });
        if (oldAbs !== newAbs) {
          await fs.rename(oldAbs, newAbs);
        }
        // Re-write with the new frontmatter so the on-disk file mirrors
        // the new taxonomy state (parent / description / etc.).
        const fm: TagFrontmatter = {
          slug: updated.slug,
          dimension: updated.dimension,
          name: updated.name,
          name_i18n: updated.name_i18n,
          parent: updated.parent ?? null,
          description: updated.description,
        };
        await atomicWrite(newAbs, serializeTagMd(fm, extractBodyFromRaw(oldRaw)));
      } catch (err) {
        // Best-effort rollback: try to restore the old file content and
        // revert the taxonomy entry. We pass the original descendants
        // (with their original slugs) so the YAML reverts cleanly.
        const rollbackOverrides = descendantOverrides.map((d) => ({
          originalSlug: d.newSlug,
          newSlug: d.originalSlug,
          newParent: d.newParent == null ? null : d.newParent.replace(newSlug, oldSlug),
        }));
        try {
          await writeTaxonomyAfterReplace(
            await loadTaxonomy(),
            dimension,
            newSlug,
            existing,
            rollbackOverrides,
          );
        } catch (rollbackErr) {
          tagStoreLog.error(
            { err: (rollbackErr as Error).message, dimension, oldSlug, newSlug },
            "taxonomy rollback failed during updateTag",
          );
        }
        // Restore the original file at the old path if it was moved
        try {
          if (oldAbs !== newAbs) {
            await fs.rename(newAbs, oldAbs);
          }
        } catch (renameErr) {
          tagStoreLog.error(
            { err: (renameErr as Error).message, dimension, oldSlug, newSlug },
            "file rollback failed during updateTag",
          );
        }
        // If the new path already had a file (rare — means we collided),
        // and the old file no longer exists at the old path, restore
        // the colliding file from the pre-rename snapshot.
        if (newExists != null && oldAbs !== newAbs) {
          try {
            await fs.writeFile(newAbs, newExists, "utf8");
          } catch (restoreErr) {
            tagStoreLog.error(
              { err: (restoreErr as Error).message, dimension, newSlug },
              "new-path restore failed during updateTag",
            );
          }
        }
        throw err;
      }
    }
  });
  clearTaxonomyCache();
  // Re-read to return the canonical, post-write tag shape.
  const fresh = await loadTaxonomy();
  const final = fresh.tags.find((x) => x.dimension === dimension && x.slug === newSlug);
  if (!final) {
    throw new Error(`Tag disappeared after update: ${dimension}:${newSlug}`);
  }
  return final;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Delete (removes from taxonomy + deletes MD)                               */
/* ────────────────────────────────────────────────────────────────────────── */

export async function deleteTag(dimension: Dimension, slug: string): Promise<void> {
  // 1. Remove the MD file first (less critical; can be restored from git).
  //    Delete BOTH the new path-style location and the legacy flat path
  //    so we never leave an orphan behind.
  const newAbs = tagAbsolutePath(dimension, slug);
  const legacyAbs = tagLegacyFlatAbsolutePath(dimension, slug);
  await withFileLock(newAbs, async () => {
    for (const abs of [newAbs, legacyAbs]) {
      try {
        await fs.unlink(abs);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }
    // Also clean up parent directory if empty (best effort, only for
    // path-style slugs whose directory was created by `mkdir -p`).
    if (slug.includes("/")) {
      const dir = path.dirname(newAbs);
      try {
        const entries = await fs.readdir(dir);
        if (entries.length === 0) await fs.rmdir(dir);
      } catch {
        /* ignore */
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

import { listRepos, patchRepo, type RepoPatch } from "./repo-store";

/**
 * Walk every repo and remove a tag reference from its frontmatter. This is a
 * best-effort cleanup: any repo that fails to read is skipped silently. Used
 * after deleting a tag, so the table doesn't show orphan chips.
 */
export async function stripTagFromRepos(
  dimension: Dimension,
  slug: string,
): Promise<{
  scanned: number;
  updated: number;
}> {
  const repos = await listRepos();
  let updated = 0;
  for (const summary of repos) {
    const dimKey: keyof TagBucketsCompat =
      dimension === "domain-app" ? "domain-app" : (dimension as keyof TagBucketsCompat);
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
        "failed to strip tag from repo",
      );
    }
  }
  return { scanned: repos.length, updated };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

type TagBucketsCompat = {
  shape: string[];
  modality: string[];
  task: string[];
  "domain-app": string[];
};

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

/**
 * M11-T4 — read a tag note, checking BOTH the new path-style location and
 * the legacy flat location. When the legacy file is found and the new
 * location is empty, the file is moved to the new path (lazy migration)
 * so subsequent reads stay on the fast path.
 */
async function readTagNoteRaw(dimension: Dimension, slug: string): Promise<string | null> {
  const newAbs = tagAbsolutePath(dimension, slug);
  const newRaw = await readFileOrNull(newAbs);
  if (newRaw != null) return newRaw;
  const legacyAbs = tagLegacyFlatAbsolutePath(dimension, slug);
  if (legacyAbs === newAbs) return null;
  const legacyRaw = await readFileOrNull(legacyAbs);
  if (legacyRaw == null) return null;
  // Lazy migration: move the legacy file to the new path. Best-effort;
  // a failure here just means future reads also take the slow path.
  try {
    await fs.mkdir(path.dirname(newAbs), { recursive: true });
    await fs.rename(legacyAbs, newAbs);
    tagStoreLog.info(
      { dimension, slug, from: legacyAbs, to: newAbs },
      "migrated legacy tag note to path-style location",
    );
  } catch (err) {
    tagStoreLog.warn(
      { dimension, slug, err: (err as Error).message },
      "legacy tag note migration failed; reads will continue to fall back",
    );
    // Return the legacy content so the read still succeeds this call.
    return legacyRaw;
  }
  return legacyRaw;
}

/**
 * Extract the body section from a serialized tag MD. The body is whatever
 * `gray-matter` would put under `content`; since we serialized with
 * `matter.stringify(content, fm)`, the on-disk format is
 * `---<yaml>---\n<content>`. We split on the closing `---` line.
 */
function extractBodyFromRaw(raw: string): string {
  // Be tolerant: only split if the file actually has a frontmatter block.
  if (!raw.startsWith("---")) return raw;
  const lines = raw.split(/\r?\n/);
  if (lines[0] !== "---") return raw;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") {
      return lines.slice(i + 1).join("\n");
    }
  }
  return raw;
}

/**
 * Replace one tag in the taxonomy (in-memory shape) and write the
 * resulting YAML. Used by `updateTag` for the atomic YAML update. The
 * caller is responsible for file locking.
 *
 * `descendantOverrides` (optional) lists tags whose `slug` AND `parent`
 * both need updating — used when renaming a slug so descendants don't
 * dangle. Keyed by the ORIGINAL (in-memory) slug.
 */
async function writeTaxonomyAfterReplace(
  t: Taxonomy,
  dimension: Dimension,
  oldSlug: string,
  replacement: Tag,
  descendantOverrides: Array<{
    originalSlug: string;
    newSlug: string;
    newParent: string | null;
  }> = [],
): Promise<void> {
  const overrideByKey = new Map(
    descendantOverrides.map((d) => [`${dimension}:${d.originalSlug}`, d] as const),
  );
  const next: Taxonomy = {
    ...t,
    tags: t.tags.map((tag) => {
      if (tag.dimension === dimension && tag.slug === oldSlug) return replacement;
      const override = overrideByKey.get(`${tag.dimension}:${tag.slug}`);
      if (override) {
        return { ...tag, slug: override.newSlug, parent: override.newParent };
      }
      return tag;
    }),
  };
  await atomicWrite(taxonomyAbsolutePath(), yaml.dump(next, { lineWidth: 100, noRefs: true }));
}

// Re-export the parse helper to make it part of the public API.
export { parseTagMd };
