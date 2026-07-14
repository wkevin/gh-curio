import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RepoFrontmatter } from './frontmatter';
import type { RepoMeta } from './github';
import { childLogger } from './logger';

/** Module-scoped pino child logger for cache events. */
const cacheLog = childLogger('cache');

/**
 * Cache layer for GitHub-sourced repo metadata.
 *
 * Mirrors the strategy in `github.repo.compare.sh`:
 * - 7-day TTL on every cached payload.
 * - Expired files are actively deleted (not just ignored), so the directory
 *   does not accumulate stale entries.
 * - On-disk format is `{ at: number, data: T }` so we can both check age
 *   and round-trip the payload losslessly.
 * - Atomic writes (tmp + rename) — same pattern as `lib/frontmatter.ts`.
 *
 * Two cache locations cooperate:
 * - **on-disk**: `~/.cache/gh-curio/github/<owner>_<name>.json` — survives
 *   process restarts and dev-server reloads.
 * - **in-memory**: a `Map` in `lib/scraper.ts` keyed by `owner/name` — fast,
 *   bounded to one process, defends against concurrent calls within a single
 *   request lifecycle.
 *
 * Both use the same 7-day TTL.
 */

export const META_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, matches github.repo.compare.sh

/**
 * Resolve the on-disk cache directory.
 *
 * Override with `CURIO_CACHE_DIR` (useful for tests and CI). Default follows
 * XDG-ish convention: `<homedir>/.cache/gh-curio/github`. Cross-platform —
 * on macOS this is non-idiomatic (`~/Library/Caches/...` would be), but
 * keeping one path avoids forking behaviour on a developer laptop.
 */
export function getCacheDir(): string {
  return process.env.CURIO_CACHE_DIR ?? path.join(os.homedir(), '.cache', 'gh-curio', 'github');
}

/** Owner/name → on-disk filename (`facebook_react.json`). Matches the shell
 *  script's `${repo//\//_}` convention. */
export function fileCacheKey(owner: string, name: string): string {
  return path.join(getCacheDir(), `${owner}_${name}.json`);
}

/**
 * True if `fetchedAt` is within the TTL window. Treats empty / unparseable
 * values as stale — a missing timestamp means we never successfully cached,
 * so we should fetch.
 */
export function isMetaFresh(fetchedAt: string | undefined | null): boolean {
  if (!fetchedAt) return false;
  const t = Date.parse(fetchedAt);
  if (Number.isNaN(t)) return false;
  return Date.now() - t < META_TTL_MS;
}

/** Internal shape stored on disk. */
interface CacheEnvelope<T> {
  at: number; // ms epoch when written
  data: T;
}

/**
 * Best-effort removal of now-empty directories left behind by an unlink,
 * walking up from `startDir` toward (but never removing) the cache root.
 *
 * Without this, a long-running instance accumulates empty sub-directories as
 * cache entries expire and get unlinked (IF-02-02). `rmdir` throws `ENOTEMPTY`
 * when siblings remain — we swallow it and stop, so populated directories are
 * never touched. The cache root itself is always preserved (`writeCache`
 * re-creates deeper levels lazily via `mkdir -p`).
 */
async function pruneEmptyDirs(startDir: string): Promise<void> {
  const root = path.resolve(getCacheDir());
  let dir = path.resolve(startDir);
  // Only prune strictly below the cache root; keep the root directory itself.
  while (dir !== root && dir.startsWith(root + path.sep)) {
    try {
      await fs.rmdir(dir); // throws ENOTEMPTY if not empty → stop walking up.
    } catch {
      break;
    }
    dir = path.dirname(dir);
  }
}

/** Unlink a stale/corrupt cache file, then prune any now-empty parent dirs. */
async function unlinkAndPrune(key: string): Promise<void> {
  await fs.unlink(key).catch(() => {});
  await pruneEmptyDirs(path.dirname(key));
}

/**
 * Read a cached payload. Returns `null` on miss (no file, expired, or corrupt).
 * Expired files are deleted as a side-effect — same as the shell script's
 * `rm -f "$file_path"` in `check_cache` — and any parent directory left empty
 * by the delete is pruned so the cache tree does not accumulate empty dirs.
 */
export async function readCache<T>(key: string): Promise<T | null> {
  let raw: string;
  try {
    raw = await fs.readFile(key, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    // Disk error → treat as miss but do not delete (could be transient).
    cacheLog.warn({ key, err: (err as Error).message }, 'cache read error');
    return null;
  }

  let envelope: CacheEnvelope<T>;
  try {
    envelope = JSON.parse(raw) as CacheEnvelope<T>;
  } catch {
    // Corrupt JSON — delete and miss, like the shell script's "single-line
    // JSON" re-download path.
    await unlinkAndPrune(key);
    return null;
  }

  if (
    typeof envelope?.at !== 'number' ||
    typeof envelope?.data !== 'object' ||
    envelope.data === null
  ) {
    await unlinkAndPrune(key);
    return null;
  }

  const age = Date.now() - envelope.at;
  if (age > META_TTL_MS) {
    await unlinkAndPrune(key);
    return null;
  }

  return envelope.data;
}

/**
 * Atomic write of a payload. Same tmp-then-rename pattern as
 * `lib/frontmatter.ts:atomicWrite`. Errors during write are rethrown after
 * best-effort cleanup of the temp file.
 */
export async function writeCache<T>(key: string, data: T): Promise<void> {
  await fs.mkdir(path.dirname(key), { recursive: true });
  const envelope: CacheEnvelope<T> = { at: Date.now(), data };
  const tmp = `${key}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(tmp, JSON.stringify(envelope, null, 2), 'utf8');
    await fs.rename(tmp, key);
  } catch (err) {
    await fs.unlink(tmp).catch(() => {});
    throw err;
  }
}

/** Force-delete a cache entry. Used by the `-d` flag equivalent. */
export async function invalidateCache(key: string): Promise<void> {
  await fs.unlink(key).catch(() => {});
}

/** Convenience: invalidate by owner/name. */
export async function invalidateRepoCache(owner: string, name: string): Promise<void> {
  await invalidateCache(fileCacheKey(owner, name));
}

/**
 * Synthesize a `RepoMeta` from a `RepoFrontmatter`. Used when the MD file's
 * `fetchedAt` is fresh enough to skip the GitHub fetch but we still need a
 * `RepoMeta` (e.g. for LLM tagging in `addRepoAction`).
 *
 * Important: callers that need `readme` for LLM input should prefer the
 * on-disk JSON cache when the frontmatter's `readme` is empty (which is the
 * case for repos imported before `topics`/`readme` were persisted). Use
 * `getCachedRepoMeta` below — it implements that fallback in one call.
 */
export function frontmatterToRepoMeta(data: RepoFrontmatter): RepoMeta {
  return {
    title: data.title,
    description: data.description,
    url: data.url,
    stars: data.stars,
    forks: data.forks,
    watchers: data.watchers,
    openIssues: data.openIssues,
    language: data.language,
    languages: data.languages,
    license: data.license,
    createdAt: data.createdAt,
    pushedAt: data.pushedAt,
    defaultBranch: data.defaultBranch,
    topics: data.topics ?? [],
    sizeKB: data.sizeKB,
    readme: data.readme ?? '',
  };
}

/**
 * Smart cache lookup for `RepoMeta`. Prefers the in-file frontmatter when
 * it's fresh AND has the LLM inputs (`readme`); otherwise falls back to the
 * on-disk JSON cache. Returns `null` when neither has a usable payload within
 * the 7-day TTL — the caller should then fall through to the cold path
 * (`runScraper`, which in turn checks the in-memory + on-disk cache layers
 * before hitting GitHub).
 *
 * This is the helper `addRepoAction` / `refreshRepoAction` use to honour
 * the user-visible "7 days no refetch" contract. The pre-M2 gap (old MD
 * files with empty `readme` / `topics`) is now closed: when the frontmatter
 * is incomplete but the on-disk cache has the real README, we use the
 * on-disk payload instead of forcing a re-fetch.
 *
 * @example
 *   const meta = await getCachedRepoMeta('facebook', 'react', doc);
 *   if (!meta) {
 *     const fresh = await runScraper('facebook/react');
 *     // ...
 *   }
 */
export async function getCachedRepoMeta(
  owner: string,
  name: string,
  frontmatter: RepoFrontmatter | null | undefined,
): Promise<RepoMeta | null> {
  // 1. Frontmatter is the freshest source — it was written by the most
  //    recent `runScraper` / `mergeGitHubMeta` call. If `fetchedAt` is
  //    within TTL AND the LLM inputs (`readme`) are populated, we can
  //    synthesize a `RepoMeta` without touching the filesystem at all.
  if (frontmatter && isMetaFresh(frontmatter.fetchedAt) && frontmatter.readme !== '') {
    return frontmatterToRepoMeta(frontmatter);
  }

  // 2. Frontmatter is stale, missing, or missing `readme` (e.g. repos
  //    imported before `topics` / `readme` were persisted to the MD
  //    file). Try the on-disk JSON cache next — same 7-day TTL as the
  //    in-memory layer in `scraper.ts`, but survives dev-server restarts.
  //    `readCache` actively deletes expired / corrupt files, so a hit
  //    here is always within the project's "no GitHub fetch" budget.
  const diskKey = fileCacheKey(owner, name);
  const diskHit = await readCache<RepoMeta>(diskKey);
  if (diskHit) return diskHit;

  return null;
}