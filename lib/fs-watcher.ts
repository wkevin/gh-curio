/**
 * Filesystem watcher for the user-data directory.
 *
 * Watches `$USER_ROOT/repos/` and `$USER_ROOT/tags/` (recursive) for `.md`
 * changes and emits debounced events that downstream consumers (currently the
 * SSE bridge in `app/api/events/route.ts`) fan out to connected clients.
 *
 * Why a module-level singleton (and not a per-request watcher)?
 *
 *   `fs.watch` is a finite OS resource — each instance consumes a file
 *   descriptor and (on Linux) an `inotify` watch. Spinning up a new watcher
 *   on every API request would (a) leak handles when the route handler
 *   exits, (b) cost noticeable latency on the first SSE connection, and
 *   (c) deliver duplicate events when multiple clients are connected.
 *   A singleton solves all three at once.
 *
 * Why `fs.watch` (Node built-in) instead of `chokidar`?
 *
 *   We deliberately avoid adding a dependency for what is a small, well-bounded
 *   use case. Node's `fs.watch` is plenty for two shallow directory trees
 *   (`repos/*.md` and `tags/<dim>/<slug>.md`), and we layer our own debounce
 *   on top to absorb the burst of events that editors like vim emit on `:w`
 *   (write temp file → rename → fsync).
 *
 * HMR survival:
 *
 *   In `next dev`, server modules are re-evaluated on changes. Attaching the
 *   singleton to `globalThis` keeps the watcher (and its debounce timers /
 *   open file descriptors) alive across module reloads so we don't leak
 *   watchers every time we edit an unrelated file.
 */

import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { getUserRoot } from './path';

/** Debounce window for editor save bursts. 100 ms comfortably swallows vim's
 *  "write temp file + rename + fsync" triple-event without feeling laggy. */
const DEBOUNCE_MS = 100;

export type FsChangeKind = 'change' | 'add' | 'unlink';

export interface FsChangeEvent {
  /** Coarsened event kind (rename collapses into add/unlink). */
  kind: FsChangeKind;
  /** Absolute filesystem path of the file that changed. */
  path: string;
  /** Path relative to `getUserRoot()` — handy for clients (e.g. URL hashes). */
  relativePath: string;
  /** Wall-clock timestamp (ms since epoch) when the debounced fire happened. */
  timestamp: number;
}

/**
 * Internal watcher implementation. Not exported — use `getFsWatcher()`.
 *
 * The constructor deliberately does NOT start watching; `start()` is invoked
 * lazily by `getFsWatcher()` so that the FIRST consumer (typically the SSE
 * route handler) is the one paying the watcher-spawn cost.
 */
class FsWatcherImpl extends EventEmitter {
  private watchers: fs.FSWatcher[] = [];
  private debounceTimers = new Map<string, NodeJS.Timeout>();
  private started = false;

  start(): void {
    if (this.started) return;
    this.started = true;

    const userRoot = getUserRoot();
    const watchRoots = [path.join(userRoot, 'repos'), path.join(userRoot, 'tags')];

    for (const dir of watchRoots) {
      this.watchDirRecursive(dir);
    }
  }

  stop(): void {
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        /* ignore — already closed */
      }
    }
    this.watchers = [];
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.started = false;
  }

  /**
   * Best-effort recursive watch.
   *
   * Tries `fs.watch(dir, { recursive: true })` first (supported on macOS and
   * Windows). On Linux — where Node throws `ERR_FEATURE_UNAVAILABLE_ON_PLATFORM`
   * for recursive watches — we fall back to walking the directory tree and
   * watching each subdirectory individually. Either way, callers see a
   * uniform stream of debounced `change` events.
   */
  private watchDirRecursive(dir: string): void {
    if (!fs.existsSync(dir)) return;

    try {
      const watcher = fs.watch(
        dir,
        { recursive: true, persistent: true },
        (event, filename) => {
          if (!filename) return;
          this.handleFsEvent(event, path.join(dir, filename.toString()));
        },
      );
      this.watchers.push(watcher);
      watcher.on('error', (err) => {
        // ENOSYS / ERR_FEATURE_UNAVAILABLE_ON_PLATFORM (Linux) → non-recursive
        if ((err as NodeJS.ErrnoException).code === 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM') {
          try {
            watcher.close();
          } catch {
            /* ignore */
          }
          this.watchDirNonRecursive(dir);
        }
      });
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM') {
        throw err;
      }
      // fall through to non-recursive
    }

    this.watchDirNonRecursive(dir);
  }

  private watchDirNonRecursive(dir: string): void {
    const watcher = fs.watch(dir, { persistent: true }, (event, filename) => {
      if (!filename) return;
      const full = path.join(dir, filename.toString());
      // New subdirectory? Watch inside it too so we catch tag notes in
      // freshly-created dimensions. Only one level deep matters for tags/
      // because the layout is `tags/<dim>/<slug>.md`.
      try {
        if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
          this.watchDirRecursive(full);
        }
      } catch {
        /* ignore — file vanished between watch and stat */
      }
      this.handleFsEvent(event, full);
    });
    this.watchers.push(watcher);

    // Seed: watch any pre-existing subdirectories so we don't miss files
    // created before the watcher came up.
    try {
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        try {
          if (fs.statSync(full).isDirectory()) {
            this.watchDirRecursive(full);
          }
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
  }

  private handleFsEvent(event: string, fullPath: string): void {
    if (!fullPath.endsWith('.md')) return;

    // Collapse bursts: editors like vim emit 2-3 events per `:w` (write tmp,
    // rename, fsync). Trailing-edge debounce per file path.
    const existing = this.debounceTimers.get(fullPath);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.debounceTimers.delete(fullPath);

      // Coarsen the raw event: `rename` is ambiguous (file created OR removed),
      // so stat the path to decide. If stat throws (race) we drop the event.
      let kind: FsChangeKind = 'change';
      if (event === 'rename') {
        try {
          kind = fs.existsSync(fullPath) ? 'add' : 'unlink';
        } catch {
          return;
        }
      }

      const userRoot = getUserRoot();
      const relativePath = path.relative(userRoot, fullPath);

      this.emit('change', {
        kind,
        path: fullPath,
        relativePath,
        timestamp: Date.now(),
      } satisfies FsChangeEvent);
    }, DEBOUNCE_MS);

    this.debounceTimers.set(fullPath, timer);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Module-level singleton (HMR-safe via globalThis cache)                    */
/* ────────────────────────────────────────────────────────────────────────── */

interface GlobalCache {
  __curioFsWatcher?: FsWatcherImpl;
}

const g = globalThis as unknown as GlobalCache;

export function getFsWatcher(): FsWatcherImpl {
  if (!g.__curioFsWatcher) {
    g.__curioFsWatcher = new FsWatcherImpl();
    g.__curioFsWatcher.start();
  }
  return g.__curioFsWatcher;
}

/**
 * Type guard: returns `true` if a given absolute path lives under a directory
 * the watcher cares about (`repos/` or `tags/`). Useful for callers that
 * want to filter out unrelated events before fan-out.
 */
export function isWatchedPath(absPath: string): boolean {
  const userRoot = getUserRoot();
  const rel = path.relative(userRoot, absPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  const top = rel.split(path.sep)[0];
  return top === 'repos' || top === 'tags';
}