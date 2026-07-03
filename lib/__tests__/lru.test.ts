import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Lru } from '../lru';

/**
 * Unit tests for the tiny Map-backed LRU used by `lib/scraper.ts` and
 * `lib/repo-store.ts`. The contract is intentionally small:
 *  - capacity bound (LRU eviction on overflow)
 *  - optional TTL (lazy prune on read, eager `prune()` on demand)
 *  - move-to-end on `get`
 *  - `peek` does NOT refresh recency
 *  - `clear()` empties everything
 */

describe('Lru — capacity', () => {
  it('evicts the LRU entry when at capacity', () => {
    const lru = new Lru<string>({ max: 2 });
    lru.set('a', 'A');
    lru.set('b', 'B');
    lru.set('c', 'C'); // a is LRU → should be evicted
    expect(lru.has('a')).toBe(false);
    expect(lru.has('b')).toBe(true);
    expect(lru.has('c')).toBe(true);
  });

  it('refreshes recency on get', () => {
    const lru = new Lru<string>({ max: 2 });
    lru.set('a', 'A');
    lru.set('b', 'B');
    lru.get('a'); // a becomes MRU
    lru.set('c', 'C'); // b is now LRU → evicted
    expect(lru.has('a')).toBe(true);
    expect(lru.has('b')).toBe(false);
    expect(lru.has('c')).toBe(true);
  });

  it('peek does NOT refresh recency', () => {
    const lru = new Lru<string>({ max: 2 });
    lru.set('a', 'A');
    lru.set('b', 'B');
    lru.peek('a'); // no move-to-end
    lru.set('c', 'C'); // a is still LRU → evicted
    expect(lru.has('a')).toBe(false);
  });

  it('replaces existing key without evicting others', () => {
    const lru = new Lru<string>({ max: 2 });
    lru.set('a', 'A');
    lru.set('b', 'B');
    lru.set('a', 'A2'); // replace, no eviction
    expect(lru.get('a')).toBe('A2');
    expect(lru.has('b')).toBe(true);
  });

  it('fires onEvict on capacity eviction', () => {
    const onEvict = vi.fn();
    const lru = new Lru<string>({ max: 1, onEvict });
    lru.set('a', 'A');
    lru.set('b', 'B');
    expect(onEvict).toHaveBeenCalledWith('a', 'A', 'capacity');
  });

  it('delete and clear work as advertised', () => {
    const lru = new Lru<string>({ max: 3 });
    lru.set('a', 'A');
    lru.set('b', 'B');
    expect(lru.delete('a')).toBe(true);
    expect(lru.delete('a')).toBe(false); // already gone
    expect(lru.size).toBe(1);
    lru.clear();
    expect(lru.size).toBe(0);
  });

  it('rejects invalid max at construction', () => {
    expect(() => new Lru<string>({ max: 0 })).toThrow();
    expect(() => new Lru<string>({ max: -1 })).toThrow();
    expect(() => new Lru<string>({ max: 1.5 })).toThrow();
  });
});

describe('Lru — TTL', () => {
  let now: number;

  beforeEach(() => {
    now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns expired entries as misses and lazily removes them', () => {
    const onEvict = vi.fn();
    const lru = new Lru<string>({ max: 5, ttlMs: 1_000, onEvict });
    lru.set('a', 'A');

    now += 999;
    expect(lru.get('a')).toBe('A'); // still fresh

    now += 2; // total +1001 > ttl
    expect(lru.get('a')).toBeUndefined();
    expect(lru.has('a')).toBe(false);
    expect(onEvict).toHaveBeenCalledWith('a', 'A', 'ttl');
  });

  it('peek also sees TTL-expired entries as undefined', () => {
    const lru = new Lru<string>({ max: 5, ttlMs: 100 });
    lru.set('a', 'A');
    now += 200;
    expect(lru.peek('a')).toBeUndefined();
  });

  it('prune() removes every expired entry eagerly', () => {
    const onEvict = vi.fn();
    const lru = new Lru<string>({ max: 5, ttlMs: 100, onEvict });
    lru.set('a', 'A');
    lru.set('b', 'B');
    now += 200;
    lru.set('c', 'C'); // this one is fresh
    expect(lru.size).toBe(3);

    const removed = lru.prune();
    expect(removed).toBe(2);
    expect(lru.has('a')).toBe(false);
    expect(lru.has('b')).toBe(false);
    expect(lru.has('c')).toBe(true);
    expect(onEvict).toHaveBeenCalledTimes(2);
  });

  it('prune() is a no-op when TTL is disabled', () => {
    const lru = new Lru<string>({ max: 5 });
    lru.set('a', 'A');
    now += 1_000_000;
    expect(lru.prune()).toBe(0);
    expect(lru.has('a')).toBe(true);
  });

  it('re-set restarts the TTL window for the same key', () => {
    const lru = new Lru<string>({ max: 5, ttlMs: 100 });
    lru.set('a', 'A');
    now += 80;
    lru.set('a', 'A2'); // reset
    now += 50; // total since first set = 130, but since reset = 50
    expect(lru.get('a')).toBe('A2');
  });
});