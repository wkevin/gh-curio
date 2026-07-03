/**
 * Tiny, dependency-free LRU cache.
 *
 * Backed by a `Map` (which preserves insertion order) so that "delete the
 * oldest entry" is a constant-time `keys().next().value` lookup. This is the
 * standard JS pattern for a sub-100-line LRU and avoids pulling in
 * `lru-cache` (which we explicitly DON'T want as a dependency for a few
 * hundred bytes of logic).
 *
 * Used by `lib/scraper.ts` (memCache) and `lib/repo-store.ts` (listRepos).
 *
 * Not generic over value shape — both call sites store plain objects so we
 * don't need a TTL-on-value. The caller passes TTL on `set`; expired entries
 * are removed on `get` (lazy) or by `prune()` (eager).
 *
 * Behavior notes:
 * - `get(key)` REFRESHES the recency of `key` (move-to-end). This is the
 *   standard LRU semantic, not LFU. Use `peek(key)` if you want a hit
 *   without bumping recency.
 * - When the cache exceeds `max`, the LEAST-recently-used entry is dropped
 *   on the next `set`. This is amortized O(1).
 * - `has(key)` returns `true` even for expired entries (caller can decide
 *   whether to treat that as a hit). Use `get(key) !== undefined` for a
 *   proper freshness check.
 */

export interface LruOptions<V> {
  /** Max entries before eviction. */
  max: number;
  /**
   * Optional per-entry TTL (ms). If set, entries older than this when read
   * are treated as misses and lazily removed. Pass `0` or omit to disable.
   */
  ttlMs?: number;
  /**
   * Optional hook fired on every eviction (capacity OR TTL). Useful for
   * observability — e.g. the scraper memCache could log when it spills.
   */
  onEvict?: (key: string, value: V, reason: 'capacity' | 'ttl') => void;
}

export class Lru<V> {
  private readonly map = new Map<string, { value: V; at: number }>();
  private readonly max: number;
  private readonly ttlMs: number;
  private readonly onEvict?: LruOptions<V>['onEvict'];

  constructor(opts: LruOptions<V>) {
    if (!Number.isInteger(opts.max) || opts.max <= 0) {
      throw new Error(`Lru: max must be a positive integer, got ${opts.max}`);
    }
    this.max = opts.max;
    this.ttlMs = opts.ttlMs ?? 0;
    this.onEvict = opts.onEvict;
  }

  /** Current size (includes possibly-expired entries until they're pruned). */
  get size(): number {
    return this.map.size;
  }

  /** True if `key` exists (does NOT check TTL). */
  has(key: string): boolean {
    return this.map.has(key);
  }

  /**
   * Read `key`. If the entry is older than `ttlMs`, it's lazily removed
   * and `undefined` is returned. A successful read refreshes recency.
   */
  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (this.ttlMs > 0 && Date.now() - entry.at >= this.ttlMs) {
      this.map.delete(key);
      this.onEvict?.(key, entry.value, 'ttl');
      return undefined;
    }
    // Move-to-end: delete + re-insert to refresh recency.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  /** Read without refreshing recency. */
  peek(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (this.ttlMs > 0 && Date.now() - entry.at >= this.ttlMs) return undefined;
    return entry.value;
  }

  /** Insert or replace. If size > max, evict the LRU entry first. */
  set(key: string, value: V): void {
    const existing = this.map.get(key);
    if (existing) {
      // Replace: refresh `at` so TTL restarts.
      this.map.delete(key);
      this.map.set(key, { value, at: Date.now() });
      return;
    }
    if (this.map.size >= this.max) {
      // Drop the oldest (first) entry. `Map` keys iterate in insertion
      // order, and we move-to-end on every `get`, so the first key is the
      // least-recently-used.
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        const dropped = this.map.get(oldestKey);
        if (dropped) {
          this.map.delete(oldestKey);
          this.onEvict?.(oldestKey, dropped.value, 'capacity');
        }
      }
    }
    this.map.set(key, { value, at: Date.now() });
  }

  /** Drop a single entry. No-op if absent. */
  delete(key: string): boolean {
    return this.map.delete(key);
  }

  /** Drop everything. */
  clear(): void {
    this.map.clear();
  }

  /**
   * Walk the cache and remove every TTL-expired entry. Useful at startup
   * to keep the map from filling up with stale entries that never got
   * `get`-read (and therefore never lazily pruned).
   */
  prune(): number {
    if (this.ttlMs <= 0) return 0;
    const now = Date.now();
    let removed = 0;
    for (const [k, v] of this.map) {
      if (now - v.at >= this.ttlMs) {
        this.map.delete(k);
        this.onEvict?.(k, v.value, 'ttl');
        removed += 1;
      }
    }
    return removed;
  }

  /** Iterate keys (insertion order — LRU first). */
  keys(): IterableIterator<string> {
    return this.map.keys();
  }
}