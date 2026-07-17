/**
 * IF-16-01 — repo info + readme refresh scheduler.
 *
 * Pure module — no `node:fs`, no `node:path`, no React. Safe to import from
 * both server and client bundles. The cron API route in
 * `app/api/cron/refresh-stale-repos/route.ts` is the only runtime caller;
 * the rest of the app talks to `refreshMeta` (the actual mutator) directly.
 *
 * Three responsibilities:
 *
 *  1. `shouldRefresh(meta, readme, ghLatestCommitDate, now)` — pure
 *     predicate. Rule 1 (stale + GH moved on) and Rule 2 (readme
 *     truncated / too small) each independently trigger a refresh.
 *
 *  2. `pickRefreshTargets(repos, readmes, ghClient, now)` — async
 *     orchestrator that pulls `/repos/{id}/commits` for each candidate
 *     to compare `ghLatestCommitDate` against `repoMeta.pushedAt`.
 *
 *  3. `runBatchRefresh(targets, refreshOne, perRunLimit)` — serial
 *     executor that calls the supplied `refreshOne(slug)` for each
 *     target up to `perRunLimit`, capturing per-target success/error.
 *
 * The split is deliberate: `shouldRefresh` is the cheap pure predicate
 * the route uses for filtering without round-tripping to GitHub;
 * `pickRefreshTargets` is the orchestrator that DOES the round-trips;
 * `runBatchRefresh` is the bounded executor that throttles per-run.
 */
import type { RepoInfoWithMtime } from './info-schema';
import { childLogger } from './logger';
import type { Octokit } from '@octokit/rest';
import { parseGitHubUrl } from './path';
import { README_TRUNCATED_MARKER } from './github';

/** Minimal repo shape the scheduler needs — slug, fetchedAt (for the
 *  14-day Rule 1 check), url (to call GitHub), pushedAt (to compare
 *  against ghLatestCommitDate). Compatible with `RepoInfoWithMtime`
 *  from `lib/info-schema.ts`. */
export type SchedulerRepoInput = Pick<
  RepoInfoWithMtime,
  'slug' | 'url' | 'fetchedAt' | 'pushedAt'
>;

/** A readme's truncation metadata, surfaced for `shouldRefresh`. */
export interface ReadmeMeta {
  /** True when the on-disk readme ends with the truncation marker. */
  truncated: boolean;
  /** On-disk size in bytes (UTF-16 code units, matching the
   *  `payload.length` measurement in `writeRepoReadme`). */
  sizeBytes: number;
}

/** Constants — exposed for tests + the cron route. */
export const REFRESH_STALENESS_MS = 14 * 24 * 60 * 60 * 1000;
export const STALE_README_BYTES = 5 * 1024;
export const DEFAULT_PER_RUN_LIMIT = 10;

const refreshLog = childLogger('refresh-scheduler');

/**
 * Pure predicate: should this repo be refreshed on the next cron tick?
 *
 * Returns `{ refresh: true, reasons: [...] }` if any rule fires;
 * the route uses the reason strings for the per-target report.
 *
 * Rule 1 — staleness + GH new commit:
 *   `meta.fetchedAt` is older than `REFRESH_STALENESS_MS` AND
 *   `ghLatestCommitDate` is later than `meta.pushedAt`.
 *   (i.e. we've been holding stale data AND GitHub actually has new commits.)
 *
 * Rule 2 — readme truncation:
 *   `readme.truncated === true` (the `<!-- truncated -->` marker is
 *   present), OR the readme is suspiciously small (< `STALE_README_BYTES`).
 *   The size floor catches stale 2KB readmes that pre-date M11-T2's
 *   truncation logic.
 *
 * A `null` `ghLatestCommitDate` (rate-limited / network error) makes
 * Rule 1 inconclusive; we still honor Rule 2 if applicable.
 */
export function shouldRefresh(
  meta: Pick<SchedulerRepoInput, 'fetchedAt' | 'pushedAt'>,
  readme: ReadmeMeta | null,
  ghLatestCommitDate: string | null,
  now: Date = new Date(),
): { refresh: boolean; reasons: string[] } {
  const reasons: string[] = [];

  // Rule 1 — stale + new GH commit
  if (ghLatestCommitDate != null) {
    const fetchedAtMs = Date.parse(meta.fetchedAt);
    const pushedAtMs = Date.parse(meta.pushedAt);
    const ghDateMs = Date.parse(ghLatestCommitDate);
    if (
      Number.isFinite(fetchedAtMs) &&
      Number.isFinite(pushedAtMs) &&
      Number.isFinite(ghDateMs) &&
      now.getTime() - fetchedAtMs > REFRESH_STALENESS_MS &&
      ghDateMs > pushedAtMs
    ) {
      reasons.push('stale_and_gh_moved');
    }
  }

  // Rule 2 — readme truncation / too small
  if (readme) {
    if (readme.truncated) reasons.push('readme_truncated');
    else if (readme.sizeBytes < STALE_README_BYTES) reasons.push('readme_too_small');
  }

  return { refresh: reasons.length > 0, reasons };
}

/** One repo's refresh job, surfaced to the caller for logging + UI. */
export interface RefreshTarget {
  slug: string;
  reasons: string[];
}

/** Result of a single `refreshOne(slug)` execution. */
export interface RefreshResult {
  slug: string;
  ok: boolean;
  /** On success: empty. On failure: the error message (sanitized). */
  reason?: string;
}

/**
 * Walk every repo, fetch its latest GH commit date, and return the
 * subset that needs refreshing. `pickRefreshTargets` does the GH
 * round-trip in the orchestration layer; the route passes a fresh
 * `Octokit` instance (so all calls share one rate-limit budget).
 *
 * Readme metadata is required for Rule 2 (truncation) but Rule 1
 * alone can fire if `readmes.get(slug)` returns undefined.
 *
 * The function is intentionally conservative on errors: a transient
 * GH failure for one repo must not abort the whole batch. Failures
 * are logged and the repo is skipped.
 */
export async function pickRefreshTargets(
  repos: SchedulerRepoInput[],
  readmes: Map<string, ReadmeMeta>,
  ghClient: Octokit,
  now: Date = new Date(),
): Promise<RefreshTarget[]> {
  const targets: RefreshTarget[] = [];

  for (const repo of repos) {
    const readme = readmes.get(repo.slug) ?? null;
    let ghLatestCommitDate: string | null = null;

    // Only fetch commits if Rule 1 *might* fire (fetchedAt is set AND
    // > 14 days old). This skips the round-trip entirely for repos
    // we've already updated today — they're guaranteed fresh.
    const fetchedAtMs = Date.parse(repo.fetchedAt);
    const rule1Possible =
      Number.isFinite(fetchedAtMs) &&
      now.getTime() - fetchedAtMs > REFRESH_STALENESS_MS;

    if (rule1Possible) {
      ghLatestCommitDate = await fetchLatestCommitDate(ghClient, repo.url);
    }

    const decision = shouldRefresh(
      { fetchedAt: repo.fetchedAt, pushedAt: repo.pushedAt },
      readme,
      ghLatestCommitDate,
      now,
    );
    if (decision.refresh) {
      targets.push({ slug: repo.slug, reasons: decision.reasons });
    }
  }

  return targets;
}

/**
 * Pull the most-recent commit date for `repo.url`. Returns `null` on
 * any failure (404 for unknown repos, 403/429 rate limits, 5xx).
 * Errors are logged at warn so the operator can spot a pattern.
 */
async function fetchLatestCommitDate(
  ghClient: Octokit,
  repoUrl: string,
): Promise<string | null> {
  const id = parseGitHubUrl(repoUrl);
  if (!id) return null;
  try {
    const { data } = await ghClient.repos.listCommits({
      owner: id.owner,
      repo: id.name,
      per_page: 1,
    });
    const first = data[0];
    if (!first) return null;
    // `commit.author.date` is ISO 8601; falls back to `committer.date`
    // when the commit has no GitHub-attached author.
    return first.commit.author?.date ?? first.commit.committer?.date ?? null;
  } catch (err) {
    refreshLog.warn(
      { url: repoUrl, err: (err as Error).message },
      'failed to fetch latest commit date; skipping Rule 1 for this repo',
    );
    return null;
  }
}

/**
 * Serial executor — calls `refreshOne(slug)` for each target up to
 * `perRunLimit`, capturing per-target success/error. Serial because
 * GH rate limits (`5000/h` with token, `60/h` without) are easy to
 * blow with parallel calls; the trade-off is a per-run wall clock of
 * `perRunLimit * <single fetch seconds>`.
 *
 * The caller is expected to pass the bound per-run (default 10). Any
 * overflow is silently dropped from this invocation; the cron route
 * can re-run the scheduler on the next tick to pick them up.
 */
export async function runBatchRefresh(
  targets: RefreshTarget[],
  refreshOne: (slug: string) => Promise<void>,
  perRunLimit: number = DEFAULT_PER_RUN_LIMIT,
): Promise<RefreshResult[]> {
  const sliced = targets.slice(0, perRunLimit);
  const results: RefreshResult[] = [];
  for (const target of sliced) {
    try {
      await refreshOne(target.slug);
      results.push({ slug: target.slug, ok: true });
      refreshLog.info(
        { slug: target.slug, reasons: target.reasons },
        'refreshed',
      );
    } catch (err) {
      const reason = (err as Error).message || 'unknown error';
      results.push({ slug: target.slug, ok: false, reason });
      refreshLog.error(
        { slug: target.slug, reasons: target.reasons, err: reason },
        'refresh failed',
      );
    }
  }
  return results;
}

/**
 * Detect a `<!-- truncated -->`-marked readme and report its byte size.
 * Convenience helper — keeps the on-disk readme → `ReadmeMeta` translation
 * in one place so the cron route and any future caller (CLI / E2E)
 * agree on the rule.
 */
export function readmeMetaFromContent(content: string | null): ReadmeMeta | null {
  if (content == null) return null;
  return {
    truncated: content.endsWith(README_TRUNCATED_MARKER + '\n') ||
      content.endsWith(README_TRUNCATED_MARKER),
    sizeBytes: content.length,
  };
}
