import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RepoFrontmatter } from './frontmatter';
import type { RepoMeta } from './github';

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
 * - **on-disk**: `~/.cache/repo-gallay/github/<owner>_<name>.json` — survives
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
 * Override with `GALLAY_CACHE_DIR` (useful for tests and CI). Default follows
 * XDG-ish convention: `<homedir>/.cache/repo-gallay/github`. Cross-platform —
 * on macOS this is non-idiomatic (`~/Library/Caches/...` would be), but
 * keeping one path avoids forking behaviour on a developer laptop.
 */
export function getCacheDir(): string {
  return process.env.GALLAY_CACHE_DIR ?? path.join(os.homedir(), '.cache', 'repo-gallay', 'github');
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
 * Read a cached payload. Returns `null` on miss (no file, expired, or corrupt).
 * Expired files are deleted as a side-effect — same as the shell script's
 * `rm -f "$file_path"` in `check_cache`.
 */
export async function readCache<T>(key: string): Promise<T | null> {
  let raw: string;
  try {
    raw = await fs.readFile(key, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    // Disk error → treat as miss but do not delete (could be transient).
    console.warn(`[cache] read error for ${key}: ${(err as Error).message}`);
    return null;
  }

  let envelope: CacheEnvelope<T>;
  try {
    envelope = JSON.parse(raw) as CacheEnvelope<T>;
  } catch {
    // Corrupt JSON — delete and miss, like the shell script's "single-line
    // JSON" re-download path.
    await fs.unlink(key).catch(() => {});
    return null;
  }

  if (
    typeof envelope?.at !== 'number' ||
    typeof envelope?.data !== 'object' ||
    envelope.data === null
  ) {
    await fs.unlink(key).catch(() => {});
    return null;
  }

  const age = Date.now() - envelope.at;
  if (age > META_TTL_MS) {
    await fs.unlink(key).catch(() => {});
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
 * case for repos imported before `topics`/`readme` were persisted).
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