import type { RepoSummary } from './repo-store';

/**
 * Pure helpers for the incremental-sync endpoint (`GET /api/repos?since=...`).
 *
 * Split out from `app/api/repos/route.ts` so the `since` parsing + filtering
 * logic can be unit-tested without standing up a Next.js route handler — same
 * pattern as `lib/export.ts` backing `app/api/export/route.ts`.
 *
 * Protocol (REST fallback for the M1-T3 SSE channel):
 *
 *   The client persists the `serverTime` from its last successful response and
 *   passes it back as `?since=<serverTime>` on reconnect. The endpoint returns
 *   only repos whose `fetchedAt` is strictly newer than that cursor, so a
 *   client that missed live SSE events (tab closed, network blip) can catch up
 *   with one cheap request instead of re-pulling the whole library.
 *
 *   A missing / malformed `since` means "I have no cursor" → full snapshot,
 *   which is exactly what a first-run client wants for bootstrap.
 */

/** Envelope returned by `GET /api/repos`. `serverTime` is the cursor the
 *  client should store and echo back as `?since=` next time. */
export interface ReposSyncResponse {
  /** Normalized (UTC ISO) echo of the `?since=` the server actually applied,
   *  or `null` when no valid cursor was given (i.e. a full snapshot). */
  since: string | null;
  /** Server clock at response time — the client's next `?since=` value. */
  serverTime: string;
  /** `repos.length`, surfaced so clients can branch without walking the array. */
  count: number;
  repos: RepoSummary[];
}

/** A parsed `?since=` cursor: the normalized ISO string (for echoing back) and
 *  its epoch-ms value (for numeric comparison against `fetchedAt`). */
export interface ParsedSince {
  iso: string;
  ms: number;
}

/**
 * Parse the raw `?since=` query value.
 *
 * Returns `null` for anything missing / blank / unparseable — callers treat
 * that as "no cursor, send everything". We normalize to epoch-ms via
 * `Date.parse` (not lexicographic string compare) so cursors carrying a
 * timezone offset — e.g. `2026-07-03T10:00:00+08:00` — compare correctly
 * against the UTC `fetchedAt` strings we store.
 */
export function parseSince(raw: string | null | undefined): ParsedSince | null {
  if (!raw) return null;
  const ms = Date.parse(raw.trim());
  if (Number.isNaN(ms)) return null;
  return { iso: new Date(ms).toISOString(), ms };
}

/**
 * Keep only repos fetched strictly after `sinceMs`.
 *
 *  - `sinceMs === null` → no cursor → return the input unchanged (full snapshot).
 *  - A repo with a missing / unparseable `fetchedAt` is DROPPED when filtering:
 *    we can't prove it's newer than the cursor, and old pre-`fetchedAt` MD
 *    files shouldn't resurface on every incremental poll. (They're still
 *    included in the full snapshot when no cursor is given.)
 *
 * The array is not mutated; `listRepos()` order (`fetchedAt` desc) is preserved.
 */
export function filterReposSince(repos: RepoSummary[], sinceMs: number | null): RepoSummary[] {
  if (sinceMs === null) return repos;
  return repos.filter((r) => {
    if (!r.fetchedAt) return false;
    const t = Date.parse(r.fetchedAt);
    return !Number.isNaN(t) && t > sinceMs;
  });
}

/**
 * Assemble the full response envelope. `now` is injectable so tests can pin
 * `serverTime` deterministically.
 */
export function buildReposSyncResponse(
  repos: RepoSummary[],
  rawSince: string | null | undefined,
  now: Date = new Date(),
): ReposSyncResponse {
  const since = parseSince(rawSince);
  const filtered = filterReposSince(repos, since ? since.ms : null);
  return {
    since: since ? since.iso : null,
    serverTime: now.toISOString(),
    count: filtered.length,
    repos: filtered,
  };
}
