/**
 * Pure tag-move validation (M11-T6).
 *
 * Centralised check used by both the drag-and-drop UI in
 * `components/taxonomy-manager.tsx` (so we can surface a friendly
 * Chinese message before round-tripping) and the server action
 * `updateTagParentAction` (defense in depth — the same rules apply
 * even if a client somehow bypasses the front-end check).
 *
 * Rules enforced:
 *
 * 1. **Source exists.** The moving tag must be present in the
 *    taxonomy snapshot.
 * 2. **No self-parent.** A tag cannot be its own parent.
 * 3. **Same dimension.** A parent must live in the same dimension as
 *    the moving tag (the YAML file is per-dimension for the
 *    parent-lookup side; cross-dimension parents are nonsense and
 *    would produce an orphan parent reference).
 * 4. **Parent exists.** A non-null parent must be a real tag in the
 *    taxonomy (server-side this is also checked on write, but we
 *    want a clean client-side error).
 * 5. **No cycles.** The new parent chain must not loop back through
 *    the moving tag (i.e. the moving tag is not a descendant of the
 *    new parent). A→B→A is the classic shape; we also detect the
 *    deeper A→B→C→A.
 * 6. **Depth ≤ MAX_SLUG_DEPTH.** After the move, the deepest
 *    descendant of the moving tag (including the moving tag itself)
 *    must sit at depth ≤ `MAX_SLUG_DEPTH` from the root. The check
 *    uses the in-memory parent chain — the path-style slug is a
 *    UI-level convention and we don't rewrite descendant slugs on
 *    a drag (M11-T4's slug-rename is a separate flow).
 *
 * This module is pure (no fs, no react) so it can be unit-tested
 * without fixtures or jsdom.
 */
import { MAX_SLUG_DEPTH, type ClientTag as Tag } from "./taxonomy-schema";
import type { Dimension } from "./tag-types";
import { derivedParentFromSlug } from "./taxonomy";

/** Compact identifier for a tag within a single dimension. */
export interface TagId {
  dimension: Dimension;
  slug: string;
}

export type ValidateResult = { ok: true } | { ok: false; error: string };

/**
 * Validate that moving the tag identified by `movingId` to live
 * under `newParentId` (or to the root when `newParentId` is `null`)
 * would leave the taxonomy in a valid state.
 *
 * IF-15-01 polish 步 4: `parent` was removed from the Tag shape; the
 * hierarchy is encoded in the path-style slug itself. So this function
 * now validates a slug-rename intent (drop the moving tag on a target
 * parent → its slug becomes `${target.slug}/${leaf}`) rather than a
 * parent-field update. Depth checks work on slug-segment count.
 *
 * @param movingId     The tag being moved.
 * @param newParentId  The tag that should become the new parent, or
 *                     `null` to detach (move to root).
 * @param taxonomy     The current taxonomy snapshot. Treated as
 *                     read-only — never mutated.
 */
export function validateTagMove(
  movingId: TagId,
  newParentId: TagId | null,
  taxonomy: readonly Tag[],
): ValidateResult {
  // 1. Source exists.
  const moving = taxonomy.find(
    (t) => t.dimension === movingId.dimension && t.slug === movingId.slug,
  );
  if (!moving) {
    return {
      ok: false,
      error: `Tag 不存在：${movingId.dimension}:${movingId.slug}`,
    };
  }

  // A no-op move (already under that parent, same dimension) is always valid.
  // IF-15-01 步 4: derive current parent from slug first segment.
  const currentParent = derivedParentFromSlug(moving.slug);
  const targetParent = newParentId?.slug ?? null;
  const sameDimension = newParentId == null || newParentId.dimension === moving.dimension;
  if (currentParent === targetParent && sameDimension) {
    return { ok: true };
  }

  // 2. No self-parent.
  if (
    newParentId &&
    newParentId.dimension === moving.dimension &&
    newParentId.slug === moving.slug
  ) {
    return { ok: false, error: "Tag 不能把自己设为父 tag" };
  }

  // 3. Same dimension.
  if (newParentId && newParentId.dimension !== moving.dimension) {
    return {
      ok: false,
      error: "父 tag 必须在同一维度内（不同维度的 tag 不能互为父子）",
    };
  }

  // 4. Parent exists.
  if (newParentId) {
    const parent = taxonomy.find(
      (t) => t.dimension === newParentId.dimension && t.slug === newParentId.slug,
    );
    if (!parent) {
      return {
        ok: false,
        error: `父 tag 不存在：${newParentId.dimension}:${newParentId.slug}`,
      };
    }
  }

  // 5. Cycle detection — walk up from the new parent using the slug-
  //    derived chain. If we hit the moving tag (or an existing cycle)
  //    the move is rejected.
  if (newParentId) {
    const visited = new Set<string>();
    let cursor: string | null = newParentId.slug;
    while (cursor) {
      const key = `${moving.dimension}:${cursor}`;
      if (visited.has(key)) {
        // An existing cycle in the taxonomy would propagate through
        // the move; the caller's taxonomy is corrupt. Surface a
        // distinct message so the operator can clean up YAML by hand.
        return {
          ok: false,
          error: `taxonomy.yml 中存在循环引用（${key}）；请先修复后再拖动`,
        };
      }
      if (cursor === moving.slug) {
        return {
          ok: false,
          error: "无法移动：新父 tag 是当前 tag 的后代（会形成循环）",
        };
      }
      visited.add(key);
      cursor = derivedParentFromSlug(cursor);
    }
  }

  // 6. Depth check — compute the effective tree depth of the new
  //    parent and the deepest descendant of the moving tag.
  const parentDepth = newParentId ? computeDepth(taxonomy, moving.dimension, newParentId.slug) : 0;
  const subtreeDepth = computeSubtreeDepthBelow(taxonomy, moving.dimension, moving.slug);
  // After the move the moving tag sits at `parentDepth + 1` and the
  // deepest descendant at `parentDepth + 1 + subtreeDepth`.
  const newDeepest = parentDepth + 1 + subtreeDepth;
  if (newDeepest > MAX_SLUG_DEPTH) {
    return {
      ok: false,
      error: `移动后深度将超过 ${MAX_SLUG_DEPTH + 1} 级（当前最深为 ${newDeepest + 1} 级）；请先调整子树`,
    };
  }

  return { ok: true };
}

/**
 * Compute the depth of a tag in the taxonomy (number of parent hops
 * to the root). `0` for root tags, `1` for a tag whose parent is a
 * root, and so on. If a cycle is encountered the walk bails out and
 * returns the depth reached up to that point — callers should run
 * cycle detection first.
 *
 * IF-15-01 步 4: depth walks the slug's `/`-segment chain rather than
 * reading the (removed) `parent` field.
 */
function computeDepth(taxonomy: readonly Tag[], dimension: Dimension, slug: string): number {
  const visited = new Set<string>();
  let depth = 0;
  let cursor: string | null = slug;
  while (cursor) {
    const key = `${dimension}:${cursor}`;
    if (visited.has(key)) break;
    visited.add(key);
    const parent = derivedParentFromSlug(cursor);
    if (!parent) break;
    depth++;
    cursor = parent;
  }
  return depth;
}

/**
 * Compute the depth of the deepest descendant of `slug` in `dimension`,
 * counting only descendants (not `slug` itself). `0` for a leaf tag.
 *
 * IF-15-01 步 4: descendants are tags whose slug starts with
 * `${slug}/` — replaces the old `tag.parent === slug` filter.
 */
function computeSubtreeDepthBelow(
  taxonomy: readonly Tag[],
  dimension: Dimension,
  slug: string,
): number {
  const children = taxonomy.filter(
    (t) => t.dimension === dimension && t.slug !== slug && t.slug.startsWith(slug + '/'),
  );
  if (children.length === 0) return 0;
  let maxChild = 0;
  for (const c of children) {
    const d = 1 + computeSubtreeDepthBelow(taxonomy, dimension, c.slug);
    if (d > maxChild) maxChild = d;
  }
  return maxChild;
}

/**
 * Return the new `parent` value (slug or `null`) the moving tag
 * should take given the validated move. Pure helper extracted so
 * callers don't have to re-derive the null-vs-slug shape.
 */
export function resolveNewParentSlug(
  newParentId: TagId | null,
  movingDimension: Dimension,
): string | null {
  if (!newParentId) return null;
  if (newParentId.dimension !== movingDimension) {
    // Defensive — the validation layer should have caught this.
    throw new Error(
      `resolveNewParentSlug: dimension mismatch (${newParentId.dimension} vs ${movingDimension})`,
    );
  }
  return newParentId.slug;
}
