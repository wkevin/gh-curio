import { listRepos, type RepoSummary } from './repo-store';
import { loadTaxonomy } from './taxonomy';
import { findOrphanTags } from './tag-reconcile';
import { rebucketTags } from './tag-bucket-fix';
import { type Dimension } from './tag-types';
import type { TagBuckets } from './frontmatter';

/**
 * IF-19-02 — Tag Doctor scan aggregator (UC-16-01 优化升级, 2026-08-05 flesh).
 *
 * Single entry point for the new Tag Doctor panel — replaces the prior
 * layout (separate `<FixBucketsPanel>` + `<ReconcilePanel>`) by emitting
 * a typed report that the UI splits into per-category sections. New
 * categories register via the `categoryScanners` map and start flowing
 * through this scan automatically.
 *
 * Design notes:
 *   - Pure I/O: scans the live `info.json` triplets + merged taxonomy.
 *   - Isolation: each category scanner is wrapped in try/catch so one
 *     category failing doesn't kill the whole report.
 *   - Bounded: report caps at 500 issues per category (UI uses virtual
 *     scroll on top of it).
 */

export type TagDoctorIssueCategory = 'misbucketed' | 'orphan';

export interface TagDoctorIssue {
  /** Stable category id (matches `TagDoctorIssueCategory`). */
  category: TagDoctorIssueCategory;
  /** Affected slug in `owner/name` form. */
  repoSlug: string;
  /** Dimension the issue lives in (for misbucketed) or was found in
   *  (for orphan). `null` when category-specific. */
  dim: Dimension | null;
  /** Category-specific payload. For misbucketed: the { current, canonical }
   *  bucket pair (`slug: fromDim → toDim`). For orphan: the offending slug. */
  detail: string;
}

export interface TagDoctorCategorySummary {
  category: TagDoctorIssueCategory;
  total: number;
  issues: TagDoctorIssue[];
}

export interface TagDoctorReport {
  scannedAt: string;
  scannedCount: number;
  categories: TagDoctorCategorySummary[];
  /** Sum of `issues.length` across all categories — drives the
   *  headline "Tag Doctor found N issues" count. */
  totalIssues: number;
}

/** Bounded scan cap so the live report never bloats the UI. */
const MAX_ISSUES_PER_CATEGORY = 500;

/**
 * Run the full Tag Doctor scan. Returns a `TagDoctorReport` that the
 * admin panel renders as 1 main panel + N category sub-sections.
 * Admin-gated by the page-side `isAdminRequest()` check; this function
 * itself is read-only and safe to call from anywhere.
 */
export async function runTagDoctorScan(): Promise<TagDoctorReport> {
  const [repos, taxonomy] = await Promise.all([listRepos(), loadTaxonomy()]);
  const knownSlugs = new Set(taxonomy.tags.map((t) => t.slug));
  const slugToDim = new Map(
    taxonomy.tags.map((t) => [t.slug, t.dimension] as const),
  );

  const categories: TagDoctorCategorySummary[] = [];
  const scannedAt = new Date().toISOString();

  for (const scanner of Object.values(categoryScanners)) {
    try {
      const issues = await scanner.scan(repos, knownSlugs, slugToDim);
      categories.push({
        category: scanner.id,
        total: issues.length,
        issues: issues.slice(0, MAX_ISSUES_PER_CATEGORY),
      });
    } catch (err) {
      // Isolation: a single category failing shouldn't kill the whole
      // report. Surface 0 issues + log so the admin sees a healthy
      // surface for unaffected categories.
      categories.push({
        category: scanner.id,
        total: 0,
        issues: [],
      });
      // eslint-disable-next-line no-console
      console.error(`[tag-doctor] ${scanner.id} scan failed:`, err);
    }
  }

  return {
    scannedAt,
    scannedCount: repos.length,
    categories,
    totalIssues: categories.reduce((sum, c) => sum + c.total, 0),
  };
}

interface TagDoctorCategoryScanner {
  id: TagDoctorIssueCategory;
  scan: (
    repos: RepoSummary[],
    knownSlugs: Set<string>,
    slugToDim: Map<string, Dimension>,
  ) => Promise<TagDoctorIssue[]>;
}

const categoryScanners: Record<TagDoctorIssueCategory, TagDoctorCategoryScanner> = {
  misbucketed: {
    id: 'misbucketed',
    async scan(repos, _knownSlugs, slugToDim) {
      const out: TagDoctorIssue[] = [];
      for (const repo of repos) {
        const tags = repo.tags as unknown as TagBuckets;
        const result = rebucketTags(tags, slugToDim);
        for (const move of result.moves) {
          out.push({
            category: 'misbucketed',
            repoSlug: repo.slug,
            dim: move.toDim,
            detail: `${move.slug}: ${move.fromDim} → ${move.toDim}`,
          });
        }
      }
      return out;
    },
  },
  orphan: {
    id: 'orphan',
    async scan(repos, knownSlugs) {
      const out: TagDoctorIssue[] = [];
      for (const repo of repos) {
        const tags = repo.tags as unknown as TagBuckets;
        const orphans = findOrphanTags(tags, knownSlugs);
        for (const issue of orphans) {
          out.push({
            category: 'orphan',
            repoSlug: repo.slug,
            dim: issue.dim,
            detail: `${issue.dim}: ${issue.slug}`,
          });
        }
      }
      return out;
    },
  },
};
