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
import { Lru } from './lru';
import { childLogger } from './logger';
import { withSpan } from './tracer';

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
 *   - in-memory LRU keyed by `owner/name`, 2000-entry cap, 7-day TTL —
 *     protects against concurrent calls within one process without OOMing
 *     on a 100k-repo monorepo.
 *   - on-disk JSON in `~/.cache/gh-curio/github/<owner>_<name>.json`,
 *     7-day TTL — survives dev-server restarts.
 *   - expired entries are actively deleted (see `lib/cache.ts:readCache`
 *     and the lazy `Lru.prune()` on `get`).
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

/** Process-local LRU cache. Bounded to `MEM_CACHE_MAX` entries so a 10k+ repo
 *  library can't push us into multi-hundred-MB of RAM. When the cap is hit,
 *  the least-recently-used entry is dropped (Map iteration order = insertion
 *  order, and we move-to-end on every read).
 *
 *  TTL is the same 7-day window as the on-disk cache; expired entries are
 *  pruned lazily on `get` (the common path) and explicitly by `pruneMemCache()`
 *  at process startup so we don't carry 7-days-worth of stale entries on the
 *  first request after a server restart.
 *
 *  Size pick: 2000 entries * ~5KB each = ~10MB worst case — comfortable for
 *  a dev process, generous for a personal library (the project's "1000+ repos
 *  ready" target). The hard cap exists so a 100k-repo monorepo scrape doesn't
 *  OOM the dev server; once we exceed 2000 we know the user is operating at
 *  a scale where the on-disk cache should be the primary source of truth.
 */
const MEM_CACHE_MAX = 2000;
const memCache = new Lru<RepoMeta>({ max: MEM_CACHE_MAX, ttlMs: META_TTL_MS });

/** Module-scoped pino child logger for scraper events. Tagged
 *  `module: scraper` so a log filter can isolate scraper chatter. */
const scraperLog = childLogger('scraper');

function memKey(owner: string, name: string): string {
  return `${owner}/${name}`;
}

function memGet(owner: string, name: string): RepoMeta | null {
  const hit = memCache.get(memKey(owner, name));
  return hit ?? null;
}

function memPut(owner: string, name: string, data: RepoMeta): void {
  memCache.set(memKey(owner, name), data);
}

/** Drop expired entries eagerly. Called once at module load. */
function pruneMemCache(): void {
  memCache.prune();
}
pruneMemCache();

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

  // Trace the whole scraper call so cache hits, GitHub fetches, and
  // subprocess spawns all share one trace_id. ELK / Datadog operators can
  // group all scraper-side events for a single repo fetch.
  return withSpan(
    {
      name: 'scraper.run',
      attributes: {
        'scraper.repo': `${id.owner}/${id.name}`,
        'scraper.url': urlOrId,
      },
    },
    async (span) => {
      // 1. In-memory hit — fastest, no syscalls.
      const memHit = memGet(id.owner, id.name);
      if (memHit) {
        span.setAttribute('scraper.cache_hit', 'memory');
        return memHit;
      }

      // 2. On-disk hit — survives restarts.
      const diskKey = fileCacheKey(id.owner, id.name);
      const diskHit = await readCache<RepoMeta>(diskKey);
      if (diskHit) {
        memPut(id.owner, id.name, diskHit);
        span.setAttribute('scraper.cache_hit', 'disk');
        return diskHit;
      }
      span.setAttribute('scraper.cache_hit', 'miss');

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
        scraperLog.warn(
          { key: diskKey, err: (err as Error).message },
          'disk cache write failed',
        );
      }

      return meta;
    },
  );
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

/** Drop every memCache entry. Exposed for tests and for the rare "wipe all"
 *  admin path. Does NOT touch the on-disk cache — that's per-repo and
 *  controlled by TTL / `invalidateScraperCache`. */
export function clearMemCache(): void {
  memCache.clear();
}

/** Read-only metrics for tests / observability. */
export function memCacheSize(): number {
  return memCache.size;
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