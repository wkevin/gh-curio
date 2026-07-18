import { describe, it, expect } from 'vitest';
import {
  checkRateLimit,
  pickTier,
  RATE_TIERS,
  MAX_ENTRIES,
  type BucketConfig,
} from '../rate-limit';

const cfg: BucketConfig = { capacity: 3, refillPerMs: 3 / 60_000 }; // 3 / min

describe('checkRateLimit — token bucket', () => {
  it('allows up to capacity in a burst, then denies', () => {
    const store = new Map();
    const t0 = 1_000_000;
    expect(checkRateLimit('ip', cfg, t0, store).allowed).toBe(true);
    expect(checkRateLimit('ip', cfg, t0, store).allowed).toBe(true);
    expect(checkRateLimit('ip', cfg, t0, store).allowed).toBe(true);
    const denied = checkRateLimit('ip', cfg, t0, store);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('refills over time', () => {
    const store = new Map();
    const t0 = 2_000_000;
    // Drain the bucket.
    for (let i = 0; i < 3; i++) checkRateLimit('ip', cfg, t0, store);
    expect(checkRateLimit('ip', cfg, t0, store).allowed).toBe(false);
    // 20s later → 1 token refilled (3/min = 1 per 20s).
    expect(checkRateLimit('ip', cfg, t0 + 20_000, store).allowed).toBe(true);
    // Immediately after, empty again.
    expect(checkRateLimit('ip', cfg, t0 + 20_000, store).allowed).toBe(false);
  });

  it('keys are independent', () => {
    const store = new Map();
    const t0 = 3_000_000;
    for (let i = 0; i < 3; i++) checkRateLimit('a', cfg, t0, store);
    expect(checkRateLimit('a', cfg, t0, store).allowed).toBe(false);
    // Different key has a full bucket.
    expect(checkRateLimit('b', cfg, t0, store).allowed).toBe(true);
  });

  it('retryAfterSeconds is at least 1 when denied', () => {
    const store = new Map();
    const t0 = 4_000_000;
    for (let i = 0; i < 3; i++) checkRateLimit('ip', cfg, t0, store);
    const r = checkRateLimit('ip', cfg, t0, store);
    expect(r.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it('evicts the oldest entry past MAX_ENTRIES', () => {
    const store = new Map();
    const t0 = 5_000_000;
    for (let i = 0; i < MAX_ENTRIES + 10; i++) {
      checkRateLimit(`ip-${i}`, cfg, t0, store);
    }
    expect(store.size).toBeLessThanOrEqual(MAX_ENTRIES);
    // The earliest keys should have been evicted.
    expect(store.has('ip-0')).toBe(false);
  });
});

describe('pickTier', () => {
  it('does not limit reads', () => {
    expect(pickTier('/api/admin/foo', 'GET')).toBeNull();
    expect(pickTier('/api/repos', 'GET')).toBeNull();
  });

  it('throttles the login POST at the login tier', () => {
    const t = pickTier('/api/admin/login', 'POST');
    expect(t?.name).toBe('login');
    expect(t?.config).toEqual(RATE_TIERS.login);
  });

  it('throttles admin writes at the adminWrite tier', () => {
    expect(pickTier('/api/admin/foo', 'POST')?.name).toBe('adminWrite');
    expect(pickTier('/api/admin/foo', 'DELETE')?.name).toBe('adminWrite');
  });

  it('throttles repo writes at the reposWrite tier', () => {
    expect(pickTier('/api/repos', 'POST')?.name).toBe('reposWrite');
    expect(pickTier('/api/repos/x/y', 'PATCH')?.name).toBe('reposWrite');
  });

  it('ignores non-matching paths', () => {
    expect(pickTier('/api/export', 'POST')).toBeNull();
    expect(pickTier('/', 'POST')).toBeNull();
  });
});
