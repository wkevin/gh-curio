/**
 * IF-16-01 — Cron-triggered repo refresh route.
 *
 * Designed to be hit by cron-job.org (or any equivalent external
 * scheduler) on a daily cadence. Auth is a single shared secret in
 * `?secret=<CRON_SECRET>`. Without the secret the route returns 403.
 *
 * Flow:
 *   1. Verify `?secret=` matches `process.env.CRON_SECRET` (constant-time).
 *   2. Read all repos + their readme metadata.
 *   3. `pickRefreshTargets` decides which repos need refreshing
 *      (14-day staleness + GH new commit, or readme truncation / too small).
 *   4. `runBatchRefresh` calls `refreshMeta(slug)` for up to 10 targets
 *      (per-run cap) and returns per-target results.
 *
 * The response shape is intentionally simple — `cron-job.org` only
 * needs a 2xx to mark success; the body is for humans debugging the
 * schedule from the browser.
 */
import { type NextRequest } from 'next/server';
import { tokensMatch } from '@/lib/admin-token';
import { childLogger } from '@/lib/logger';
import { refreshMeta } from '@/lib/repo-store';
import { listRepos, readRepoInfo, readRepoReadme } from '@/lib/repo-store';
import { getOctokit } from '@/lib/github';
import {
  pickRefreshTargets,
  runBatchRefresh,
  readmeMetaFromContent,
  DEFAULT_PER_RUN_LIMIT,
  type RefreshResult,
} from '@/lib/refresh-scheduler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const routeLog = childLogger('api.cron.refresh-stale-repos');

/** Read CRON_SECRET once per request — env reads are cheap but
 *  this also gives the route a single canonical trim/normalize path. */
function getCronSecret(): string | null {
  const raw = process.env.CRON_SECRET;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * GET handler.
 *
 * Query string: `?secret=<CRON_SECRET>`.
 * Responses:
 *   200 — `{ refreshed, failed, results: [{slug, ok, reason}] }`
 *   403 — missing or wrong secret, or CRON_SECRET not configured
 *   500 — unexpected error (the caller will retry on the next tick)
 */
export async function GET(req: NextRequest): Promise<Response> {
  const expected = getCronSecret();
  if (expected == null) {
    routeLog.warn(
      'CRON_SECRET is not configured — refusing the request so the route cannot be probed from outside',
    );
    return new Response(
      JSON.stringify({ ok: false, error: 'NO_CRON_SECRET_CONFIGURED' }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    );
  }
  const presented = req.nextUrl.searchParams.get('secret') ?? '';
  if (!tokensMatch(expected, presented)) {
    routeLog.warn('cron refresh request with wrong or missing secret');
    return new Response(
      JSON.stringify({ ok: false, error: 'FORBIDDEN' }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    );
  }

  try {
    const summaries = await listRepos();
    if (summaries.length === 0) {
      return new Response(
        JSON.stringify({ refreshed: 0, failed: 0, results: [] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }

    // Hydrate summaries → RepoInfoWithMtime so the scheduler has
    // `url` + `pushedAt` (which RepoSummary omits). One disk read per
    // repo; cron cadence tolerates the latency.
    const fullRepos = (
      await Promise.all(
        summaries.map(async (s) => {
          const full = await readRepoInfo(s.slug);
          return full ? { slug: full.slug, url: full.url, fetchedAt: full.fetchedAt, pushedAt: full.pushedAt } : null;
        }),
      )
    ).filter((r): r is NonNullable<typeof r> => r != null);

    // Build the readme metadata map. Each readRepoReadme is cheap (a
    // small disk read) but we still skip the round-trip when the
    // readme file doesn't exist.
    const readmes = new Map<string, NonNullable<ReturnType<typeof readmeMetaFromContent>>>();
    for (const repo of summaries) {
      const content = await readRepoReadme(repo.slug);
      const meta = readmeMetaFromContent(content);
      if (meta) readmes.set(repo.slug, meta);
    }

    const targets = await pickRefreshTargets(fullRepos, readmes, getOctokit());
    routeLog.info({ totalRepos: fullRepos.length, candidates: targets.length }, 'picked refresh candidates');

    const results: RefreshResult[] = await runBatchRefresh(
      targets,
      async (slug) => {
        // refreshMeta returns RefreshMetaResult but we only care that
        // the call succeeded; errors propagate as rejected promises
        // which runBatchRefresh captures into RefreshResult.
        await refreshMeta(slug);
      },
      DEFAULT_PER_RUN_LIMIT,
    );

    const refreshed = results.filter((r) => r.ok).length;
    const failed = results.length - refreshed;
    routeLog.info({ refreshed, failed, cap: DEFAULT_PER_RUN_LIMIT }, 'batch done');

    return new Response(
      JSON.stringify({ refreshed, failed, results }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  } catch (err) {
    routeLog.error({ err: (err as Error).message }, 'cron refresh failed');
    return new Response(
      JSON.stringify({ ok: false, error: 'INTERNAL' }),
      { status: 500, headers: { 'content-type': 'application/json' } },
    );
  }
}
