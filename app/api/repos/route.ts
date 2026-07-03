/**
 * `GET /api/repos?since=ISO_DATETIME` — REST fallback for incremental sync.
 *
 * The live push channel is SSE (`GET /api/events`, M1-T3). This endpoint is the
 * catch-up path: a client that dropped off the SSE stream (tab closed, network
 * blip) reconnects, then pulls everything it missed with one request instead of
 * re-rendering the whole library.
 *
 *   `?since=2026-07-03T10:00:00Z` → repos with `fetchedAt` strictly newer.
 *   missing / malformed `since`    → full snapshot (first-run bootstrap).
 *
 * Response (see `lib/repos-sync.ts:ReposSyncResponse`):
 *
 *   {
 *     since:      "2026-07-03T02:00:00.000Z" | null,  // normalized cursor echo
 *     serverTime: "2026-07-03T02:05:11.123Z",         // store → next ?since=
 *     count:      3,
 *     repos:      [ ...RepoSummary ]
 *   }
 *
 * The `since` parsing + filtering lives in `lib/repos-sync.ts` so it can be
 * unit-tested without a Next.js runtime; this file is a thin shell (same split
 * as `app/api/export/route.ts` ↔ `lib/export.ts`).
 */

import { listRepos } from '@/lib/repo-store';
import { buildReposSyncResponse } from '@/lib/repos-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const repos = await listRepos();
  const body = buildReposSyncResponse(repos, url.searchParams.get('since'));

  return Response.json(body, {
    // A sync snapshot is point-in-time; never let a proxy hand back a stale one.
    headers: { 'Cache-Control': 'no-store' },
  });
}
