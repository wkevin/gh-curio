/**
 * Tag-dimension dependency rules (UC-10 / IF-11 / DA-16) — **server-only
 * loader**.
 *
 * The pure evaluators (`whenMatches`, `evaluateDependencies`, etc.) live in
 * `lib/tag-dependencies-core.ts` and have zero Node-only imports, so client
 * code (TagEditor, TagFilterBar, useTagDependencies hook) imports them
 * directly from there. This file exists only for the server-only
 * `loadDependencies()` that reads `data/taxonomy.yml` via `lib/taxonomy` —
 * that import is deferred with `await import()` so importing this file
 * doesn't drag `lib/taxonomy` (and `proper-lockfile`) into a client bundle.
 */
export {
  whenMatches,
  evaluateDependencies,
  getVisibleDims,
  getHiddenDims,
  getRequiredDims,
  isLegalCombination,
  bucketsToSelected,
  formatConstraintsForPrompt,
  DIMENSION_IDS,
  type DependencyRule,
  type DependencyWhen,
} from './tag-dependencies-core';

/**
 * Load the dependency rules from `data/taxonomy.yml`. Server-only (reads fs
 * via `lib/taxonomy`), imported dynamically so the pure helpers above stay
 * client-safe. Returns `[]` when the taxonomy declares no `dependencies`
 * (v1 backward-compatible "no rules").
 */
import type { DependencyRule } from './tag-dependencies-core';

export async function loadDependencies(): Promise<DependencyRule[]> {
  const { loadTaxonomy } = await import('./taxonomy');
  const t = await loadTaxonomy();
  return t.dependencies ?? [];
}
