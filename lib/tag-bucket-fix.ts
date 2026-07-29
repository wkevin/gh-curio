/**
 * IF — tag bucket re-alignment (cross-dim tag-fix integrity helper).
 *
 * Shared between:
 *  - `server/actions/repos.ts:fixMisbucketedTagsAction` (admin UI)
 *  - `scripts/fix-misbucketed-tags.ts` (cron / CLI)
 *
 * Background
 * ----------
 * When a user "fixes" a misclassified tag by moving it across dimensions
 * (e.g. `s-ai/01-agent` → `d-ai/01-agent`, shape → domain), the **slug**
 * often gets updated in `repos/<owner>__<name>/notes.md` frontmatter while
 * the **bucket key** stays stale:
 *
 *     tags:
 *       shape: [d-ai/01-agent, ...]   # ← wrong! `d-` belongs in domain
 *       domain: []
 *
 * The repo's tag editor misrenders the tag (wrong dimension row), the
 * filter / dependency-rule pipeline reads from the wrong bucket, and
 * future rename operations cascade from the wrong anchor.
 *
 * Taxonomy is the source of truth for `slug → dimension`. This module
 * provides a single pure helper that, given a repo's current `TagBuckets`
 * + a `slugToDim` lookup, returns the corrected buckets + a log of moves
 * and orphans. The caller is responsible for the actual file write
 * (server action uses `patchRepo`, CLI uses `atomicWrite`).
 *
 * Pure, no `node:fs` — safe for both client and server bundles.
 */

import { ALL_DIMS, type Dimension } from './tag-types';

/** Mirrors `lib/notes-schema.ts:TagBucketsSchema` — kept local so this
 *  file has no Zod / filesystem dependency. The two stay in lockstep by
 *  test coverage. */
export interface TagBuckets {
  shape: string[];
  modality: string[];
  task: string[];
  domain: string[];
  industry: string[];
}

export interface Move {
  slug: string;
  fromDim: Dimension;
  toDim: Dimension;
}

export interface OrphanEntry {
  slug: string;
  dim: Dimension;
}

export interface RebucketResult {
  next: TagBuckets;
  moves: Move[];
  /** Slugs not present in `slugToDim` — preserved in their original bucket.
   *  Cleanup of orphans is the caller's job (e.g. `reconcileTagsAction`). */
  orphans: OrphanEntry[];
}

function emptyBuckets(): TagBuckets {
  return { shape: [], modality: [], task: [], domain: [], industry: [] };
}

/**
 * Pure: re-bucket every tag to its canonical (taxonomy-registered) dimension.
 *
 * Behavior:
 *  - Tag present in `slugToDim` → ends up in `slugToDim.get(slug)` bucket.
 *  - Tag absent from `slugToDim` → preserved in its current bucket (orphan;
 *    caller can warn).
 *  - Slug already in correct bucket → left in place.
 *  - Duplicates within or across buckets collapse to a single occurrence in
 *    the canonical bucket (first-seen order preserved; `ALL_DIMS` order on
 *    the outer loop gives a deterministic tie-break).
 *
 * @param tags      Current `TagBuckets` from one repo's frontmatter.
 * @param slugToDim  `slug → canonical dim` lookup built from `loadTaxonomy()`.
 * @returns          Next-state buckets + per-slug move / orphan log.
 */
export function rebucketTags(
  tags: TagBuckets,
  slugToDim: ReadonlyMap<string, Dimension>,
): RebucketResult {
  const next = emptyBuckets();
  const moves: Move[] = [];
  const orphans: OrphanEntry[] = [];
  const seen = new Set<string>();

  for (const dim of ALL_DIMS) {
    const list = tags[dim] ?? [];
    for (const slug of list) {
      if (seen.has(slug)) continue;
      seen.add(slug);

      const canonical = slugToDim.get(slug);
      if (canonical == null) {
        orphans.push({ slug, dim });
        next[dim].push(slug);
        continue;
      }
      if (canonical !== dim) {
        moves.push({ slug, fromDim: dim, toDim: canonical });
        next[canonical].push(slug);
      } else {
        next[dim].push(slug);
      }
    }
  }
  return { next, moves, orphans };
}
