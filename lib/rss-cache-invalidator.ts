import fs from 'node:fs';
import path from 'node:path';
import { auditLogPath, getUserRoot, rssCachePath } from './path';

/**
 * IF-26-01 — invalidates the on-disk RSS cache when the audit log changes.
 *
 * We deliberately keep this watcher separate from `lib/fs-watcher.ts`:
 *   - `fs-watcher` fans `change` events out to SSE clients (browser refresh
 *     banner) — those events only carry `.md` files. Adding the JSONL audit
 *     log would mean new SSE event types the UI doesn't know how to consume.
 *   - The RSS cache only needs an "invalidate now" signal; an in-process
 *     EventEmitter with one consumer (the cache file) is plenty.
 *
 * The watcher is a module-level singleton so HMR doesn't leak file
 * descriptors in dev. Same `globalThis` pattern as `fs-watcher.ts`.
 *
 * Why not use the existing `fs-watcher` emit? Two reasons:
 *   1. Decoupling — the audit log path is part of the cache-invalidation
 *      contract, not the user-facing filesystem events.
 *   2. Robustness — even if SSE delivery drops, the cache invalidation is
 *      local + immediate, so the next `/feed.xml` request reflects the new
 *      state.
 */

const DEBOUNCE_MS = 100;

interface GlobalCache {
  __curioRssCacheInvalidator?: {
    watcher: fs.FSWatcher | null;
    timer: NodeJS.Timeout | null;
  };
}

const g = globalThis as unknown as GlobalCache;

/**
 * Idempotent — safe to invoke from the layout and from `app/feed.xml/route.ts`.
 * Returns the watcher so callers can close it (tests, teardown).
 */
export function startRssCacheInvalidator(): fs.FSWatcher | null {
  if (g.__curioRssCacheInvalidator?.watcher) {
    return g.__curioRssCacheInvalidator.watcher;
  }

  const userRoot = getUserRoot();
  const logPath = auditLogPath();
  const cachePath = rssCachePath();

  // Try to watch the audit log's parent directory. The file itself may not
  // exist yet on a fresh install, and `fs.watch` on a non-existent path
  // throws on every platform. Watching the directory + filtering by name
  // covers creation + modification + deletion uniformly.
  const watchDir = path.dirname(logPath);

  let watcher: fs.FSWatcher | null = null;
  try {
    if (!fs.existsSync(userRoot)) {
      // USER_ROOT missing → nothing to watch yet; bail silently. The route
      // handler falls back to "no audit log → empty feed".
      g.__curioRssCacheInvalidator = { watcher: null, timer: null };
      return null;
    }
    fs.mkdirSync(watchDir, { recursive: true });
    watcher = fs.watch(watchDir, { persistent: false }, (event, filename) => {
      if (!filename) return;
      const name = filename.toString();
      if (name !== '.audit-log.jsonl' && name !== '.audit-log.jsonl.gz') return;
      schedule(cachePath);
    });
    watcher.on('error', () => {
      // ENOSPC / ENOMEM / etc. — silently drop. The route handler will
      // still produce a fresh feed on cache miss.
    });
  } catch {
    watcher = null;
  }

  g.__curioRssCacheInvalidator = { watcher, timer: null };
  return watcher;
}

/**
 * Debounced cache invalidation. Burst events (multiple appends in quick
 * succession) collapse into a single `rm` call.
 */
function schedule(cachePath: string): void {
  if (!g.__curioRssCacheInvalidator) return;
  if (g.__curioRssCacheInvalidator.timer) {
    clearTimeout(g.__curioRssCacheInvalidator.timer);
  }
  g.__curioRssCacheInvalidator.timer = setTimeout(() => {
    g.__curioRssCacheInvalidator!.timer = null;
    try {
      fs.rmSync(cachePath, { force: true });
    } catch {
      // best-effort
    }
  }, DEBOUNCE_MS);
}

/**
 * Manually invalidate the cache. Called by the route handler after a fresh
 * write so a concurrent reader (next request) gets the new state immediately
 * even if the watcher hasn't fired yet (race window on append → stat order).
 */
export function invalidateRssCache(): void {
  schedule(rssCachePath());
}

/** Tests / teardown — close the watcher if any. */
export function stopRssCacheInvalidator(): void {
  if (!g.__curioRssCacheInvalidator) return;
  if (g.__curioRssCacheInvalidator.timer) {
    clearTimeout(g.__curioRssCacheInvalidator.timer);
    g.__curioRssCacheInvalidator.timer = null;
  }
  if (g.__curioRssCacheInvalidator.watcher) {
    try {
      g.__curioRssCacheInvalidator.watcher.close();
    } catch {
      // already closed
    }
    g.__curioRssCacheInvalidator.watcher = null;
  }
}