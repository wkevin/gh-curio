import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fetchRepoMeta, type RepoMeta } from './github';
import { getRoot } from './path';
import { parseGitHubUrl } from './path';
import {
  fileCacheKey,
  META_TTL_MS,
  readCache,
  writeCache,
} from './cache';

/**
 * Scraper adapter.
 *
 * Two execution modes:
 * 1. **Default (inline)**: delegates to `lib/github.ts` using @octokit/rest.
 *    Faster (no subprocess), works without any external script.
 * 2. **Custom (CLI)**: if `scripts/scraper/index.js` exists at the project
 *    root, the runner shells out to it. Output must be a JSON object on
 *    stdout matching the `RepoMeta` interface. The legacy `ScraperOutput`
 *    contract from the project README is a strict subset of `RepoMeta`,
 *    so existing scripts work without changes.
 *
 * Use `hasUserScraper()` to detect mode at runtime (e.g., to show a banner
 * in the UI: "Using custom scraper at scripts/scraper/index.js").
 *
 * Cache strategy (matches `github.repo.compare.sh`):
 *   - in-memory Map keyed by `owner/name`, 7-day TTL — protects against
 *     concurrent calls within one process.
 *   - on-disk JSON in `~/.cache/repo-gallay/github/<owner>_<name>.json`,
 *     7-day TTL — survives dev-server restarts.
 *   - expired entries are actively deleted (see `lib/cache.ts:readCache`).
 *   - on GitHub API errors (rate limit / 404) we DO NOT cache the failure
 *     so the next call can retry immediately.
 */

const CUSTOM_SCRAPER_PATH = 'scripts/scraper/index.js';

export function hasUserScraper(): boolean {
  return fs.existsSync(path.join(getRoot(), CUSTOM_SCRAPER_PATH));
}

/** Convenience alias for `hasUserScraper` — the function name reads more
 *  naturally at call sites like "is the app using a custom scraper?". */
export const isUsingCustomScraper = hasUserScraper;

export function getUserScraperPath(): string | null {
  return hasUserScraper() ? path.join(getRoot(), CUSTOM_SCRAPER_PATH) : null;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Caching layer                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/** Process-local LRU-ish cache. We don't bound size — the expected universe
 *  is < 5k repos and each entry is a few KB, so 5k * 5KB = 25MB worst case.
 *  If that ever matters, swap this for an `lru-cache` instance. */
const memCache = new Map<string, { at: number; data: RepoMeta }>();

function memKey(owner: string, name: string): string {
  return `${owner}/${name}`;
}

function memGet(owner: string, name: string): RepoMeta | null {
  const entry = memCache.get(memKey(owner, name));
  if (!entry) return null;
  if (Date.now() - entry.at >= META_TTL_MS) {
    memCache.delete(memKey(owner, name));
    return null;
  }
  return entry.data;
}

function memPut(owner: string, name: string, data: RepoMeta): void {
  memCache.set(memKey(owner, name), { at: Date.now(), data });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Public API                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Run the active scraper and return a `RepoMeta`.
 *
 * Cache-aware: checks in-memory first, then on-disk, then falls through to
 * the actual scraper (CLI or HTTP). On a hit, no network is touched.
 *
 * @param urlOrId  GitHub URL or `owner/name` shorthand.
 */
export async function runScraper(urlOrId: string): Promise<RepoMeta> {
  const id = parseGitHubUrl(urlOrId);
  if (!id) throw new Error(`Invalid GitHub URL or shorthand: ${urlOrId}`);

  // 1. In-memory hit — fastest, no syscalls.
  const memHit = memGet(id.owner, id.name);
  if (memHit) return memHit;

  // 2. On-disk hit — survives restarts.
  const diskKey = fileCacheKey(id.owner, id.name);
  const diskHit = await readCache<RepoMeta>(diskKey);
  if (diskHit) {
    memPut(id.owner, id.name, diskHit);
    return diskHit;
  }

  // 3. Cold path — actually invoke the scraper.
  const custom = getUserScraperPath();
  const meta = custom
    ? await runCustomScraper(custom, urlOrId)
    : await fetchRepoMeta(urlOrId);

  // 4. Populate both cache layers. Errors here are non-fatal — we'd rather
  //    return the data than fail the request because /tmp is full.
  memPut(id.owner, id.name, meta);
  try {
    await writeCache(diskKey, meta);
  } catch (err) {
    console.warn(`[scraper] disk cache write failed for ${diskKey}: ${(err as Error).message}`);
  }

  return meta;
}

/** Force-invalidate the cache for one repo. Equivalent to the shell script's
 *  `-d` flag. Useful from the UI's "Refresh" button when the user wants to
 *  bypass the 7-day TTL. */
export async function invalidateScraperCache(urlOrId: string): Promise<void> {
  const id = parseGitHubUrl(urlOrId);
  if (!id) return;
  memCache.delete(memKey(id.owner, id.name));
  const diskKey = fileCacheKey(id.owner, id.name);
  try {
    await fs.promises.unlink(diskKey);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

function runCustomScraper(scriptPath: string, urlOrId: string): Promise<RepoMeta> {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', [scriptPath, urlOrId], {
      cwd: getRoot(),
      env: process.env,
      timeout: 60_000,
    });

    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    proc.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));

    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Scraper exited with code ${code}: ${stderr}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        // Validate minimally — full validation is the responsibility of the script author.
        if (typeof parsed !== 'object' || parsed === null) {
          reject(new Error('Scraper output must be a JSON object'));
          return;
        }
        // Trust the script's output; the only required field is `url` so callers
        // can confirm which repo this metadata is for.
        if (typeof parsed.url !== 'string') {
          reject(new Error('Scraper output missing required `url` field'));
          return;
        }
        resolve(parsed as RepoMeta);
      } catch (err) {
        reject(new Error(`Scraper output is not valid JSON: ${(err as Error).message}`));
      }
    });
  });
}