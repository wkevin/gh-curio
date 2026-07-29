/**
 * IF-19-01 / UC-16-01 (DA-27) — Tag reconciliation pure helpers.
 *
 * Side-effect-free detection of "orphan tags" — repo tag slugs that no
 * longer exist in the merged taxonomy. The canonical use is
 * `findOrphanTags()`; `hasOrphanTags()` is a convenience predicate for
 * list-page warn chips / filtering ("仅看含失效 tag").
 *
 * Critical constraints (DA-27 §"检测"):
 *  1. **Read-time computation, never persisted.** Nothing in this module
 *     writes to disk. `TagBucketsSchema` stays `z.array(z.string())` — no
 *     orphan flag in frontmatter, no extra column. This preserves the
 *     IF-01-02 field-ownership contract (GitHub-sourced vs user-owned
 *     vs LLM-suggested); an orphan is purely a derived view, not new
 *     user data.
 *  2. **Client/server symmetric.** No `node:fs` / `node:path` / Node-only
 *     imports; safe to use from RSC server actions and from client
 *     components. The `known`-set is a caller-supplied argument so we
 *     don't drag taxonomy loaders (cache + fs + zod) into the browser.
 *  3. **Pure, deterministic.** Same input → same output; covered by
 *     unit tests in `__tests__/tag-reconcile.test.ts`.
 *
 * The dimension-driven `TagBuckets` type duplicates the structural
 * shape of `lib/frontmatter.ts:TagBucketsSchema` but is intentionally
 * declared locally so this module stays client-safe. The two
 * definitions are kept in lockstep by test coverage; consolidating
 * into `lib/tag-types.ts` is a future refactor candidate.
 */

import { ALL_DIMS, type Dimension } from './tag-types';

/**
 * Structural shape of a repo's 5-dimension tag buckets. Kept structurally
 * identical to `lib/frontmatter.ts:TagBuckets` (which is Zod-derived)
 * — see the test file for the cross-import compatibility assertion.
 */
export type TagBuckets = {
  shape: string[];
  modality: string[];
  task: string[];
  domain: string[];
  industry: string[];
};

/** A single orphan tag entry — kept dim-qualified so the admin
 *  reconcile panel can route "map to slug X" picks to the right dim. */
export type OrphanTag = { dim: Dimension; slug: string };

/**
 * Scan a repo's `TagBuckets` (all 4 dims) and return the entries whose
 * slug is not present in the supplied `known` set.
 *
 * Order is deterministic: outer loop is `ALL_DIMS` order
 * (shape → modality → task → domain), inner loop preserves the input
 * array's order. Tests pin both axes.
 *
 * @param tags   Repo tag buckets (read straight from `info.json`).
 * @param known  Set of every slug valid in the **merged** taxonomy
 *               (system + `$USER_ROOT/taxonomy.yml` overlay). Caller
 *               is responsible for building this via `loadTaxonomy()`
 *               on the server side, or deriving from a client-cached
 *               taxonomy payload on the client side.
 * @returns     Orphan entries. Empty array means "all tags are valid".
 */
export function findOrphanTags(
  tags: TagBuckets,
  known: ReadonlySet<string>,
): OrphanTag[] {
  const orphans: OrphanTag[] = [];
  for (const dim of ALL_DIMS) {
    for (const slug of tags[dim]) {
      if (!known.has(slug)) {
        orphans.push({ dim, slug });
      }
    }
  }
  return orphans;
}

/**
 * Boolean convenience: does the repo have *any* orphan tag?
 *
 * Used in two places:
 *  - list-page warn chip ("⚠ 含失效 tag") — avoids allocating an array
 *    just to check `length > 0`
 *  - "仅看含失效 tag" 筛选 — same shortcut on the client side
 *
 * Behavior matches `findOrphanTags(tags, known).length > 0` exactly;
 * implementation is folded into a single pass to save allocations on
 * hot pages with 1000+ repos.
 */
export function hasOrphanTags(tags: TagBuckets, known: ReadonlySet<string>): boolean {
  for (const dim of ALL_DIMS) {
    for (const slug of tags[dim]) {
      if (!known.has(slug)) return true;
    }
  }
  return false;
}
