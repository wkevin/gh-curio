/**
 * M13-T2 — unit tests for `lib/admin-token.ts`.
 *
 * Coverage targets:
 * - **getAdminToken** reads from `process.env.CURIO_ADMIN_TOKEN` and
 *   trims whitespace; an unset / empty env returns `null`.
 * - **tokensMatch** is constant-time on equal length and short-
 *   circuits to false on length mismatch.
 * - **signTimestamp / buildCookieValue / parseCookieValue /
 *   verifyCookieValue** are the round-trip the cookie layer relies
 *   on. Tested for: happy path, signature mismatch, future-issued
 *   timestamps, stale (>24h) timestamps, malformed shapes.
 * - **Brute-force** state machine: 5 failures in a window trips
 *   `AdminCooldownError`; `clearBruteForce` resets; elapsed cooldown
 *   re-arms the bucket; `_resetBruteForceStateForTests` clears all.
 * - **getIpFromHeaders** prefers `x-forwarded-for` (leftmost), falls
 *   back to `x-real-ip`, then `'unknown'`.
 *
 * Test isolation: each top-level `describe` resets the
 * process-local brute-force state in `beforeEach` so a leaked failure
 * doesn't bleed across suites.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ADMIN_COOKIE_NAME,
  COOKIE_MAX_AGE_MS,
  AdminCooldownError,
  buildCookieValue,
  clearBruteForce,
  getAdminToken,
  getBruteForceRecord,
  getIpFromHeaders,
  parseCookieValue,
  resetBruteForceStateForTests,
  signTimestamp,
  tokensMatch,
  verifyCookieValue,
  verifySignature,
} from '../admin-token';

beforeEach(() => {
  resetBruteForceStateForTests();
  delete process.env.CURIO_ADMIN_TOKEN;
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Token env lookup                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getAdminToken', () => {
  it('returns null when CURIO_ADMIN_TOKEN is unset', () => {
    expect(getAdminToken()).toBeNull();
  });

  it('returns null when CURIO_ADMIN_TOKEN is empty', () => {
    process.env.CURIO_ADMIN_TOKEN = '';
    expect(getAdminToken()).toBeNull();
  });

  it('returns null when CURIO_ADMIN_TOKEN is whitespace-only', () => {
    process.env.CURIO_ADMIN_TOKEN = '   ';
    expect(getAdminToken()).toBeNull();
  });

  it('returns the trimmed token when set', () => {
    process.env.CURIO_ADMIN_TOKEN = '  super-secret  ';
    expect(getAdminToken()).toBe('super-secret');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Constant-time equality                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

describe('tokensMatch', () => {
  it('returns true on equal strings', () => {
    expect(tokensMatch('abc', 'abc')).toBe(true);
  });

  it('returns false on different strings of equal length', () => {
    expect(tokensMatch('abc', 'abd')).toBe(false);
  });

  it('short-circuits to false on length mismatch', () => {
    // Length itself isn't secret (the attacker observes the cookie
    // format), so no need for constant-time on this branch.
    expect(tokensMatch('abc', 'abcd')).toBe(false);
    expect(tokensMatch('a', '')).toBe(false);
  });

  it('accepts very long tokens (openssl rand -hex 32 produces 64-char strings)', () => {
    const tok = 'a'.repeat(64);
    expect(tokensMatch(tok, tok)).toBe(true);
    expect(tokensMatch(tok, 'b'.repeat(64))).toBe(false);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Cookie signing — round-trip / negative paths                              */
/* ────────────────────────────────────────────────────────────────────────── */

describe('signTimestamp + verifySignature', () => {
  it('produces a stable hex signature for a fixed (ts, secret) pair', () => {
    const sig = signTimestamp(1700000000000, 'k');
    expect(sig).toMatch(/^[0-9a-f]{64}$/); // SHA-256 = 32 bytes = 64 hex chars
  });

  it('different secrets produce different signatures', () => {
    const a = signTimestamp(1700000000000, 'one');
    const b = signTimestamp(1700000000000, 'two');
    expect(a).not.toBe(b);
  });

  it('different timestamps produce different signatures', () => {
    const a = signTimestamp(1700000000000, 'k');
    const b = signTimestamp(1700000000001, 'k');
    expect(a).not.toBe(b);
  });

  it('verifySignature returns true on a correct pair', () => {
    const ts = 1700000000000;
    const sig = signTimestamp(ts, 'k');
    expect(verifySignature(ts, sig, 'k')).toBe(true);
  });

  it('verifySignature returns false on a tampered signature', () => {
    const ts = 1700000000000;
    const sig = signTimestamp(ts, 'k');
    // Flip the last hex digit
    const tampered = sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0');
    expect(verifySignature(ts, tampered, 'k')).toBe(false);
  });
});

describe('buildCookieValue + parseCookieValue', () => {
  it('round-trips through parseCookieValue', () => {
    const value = buildCookieValue(1700000000000, 'secret');
    const parsed = parseCookieValue(value);
    expect(parsed).not.toBeNull();
    expect(parsed!.ts).toBe(1700000000000);
    expect(parsed!.sig).toMatch(/^[0-9a-f]{64}$/);
  });

  it('parseCookieValue returns null for missing input', () => {
    expect(parseCookieValue(undefined)).toBeNull();
    expect(parseCookieValue(null)).toBeNull();
    expect(parseCookieValue('')).toBeNull();
  });

  it('parseCookieValue returns null for malformed shapes', () => {
    // missing signature
    expect(parseCookieValue('1700000000000.')).toBeNull();
    // missing timestamp
    expect(parseCookieValue('.abc')).toBeNull();
    // no dot
    expect(parseCookieValue('abc')).toBeNull();
    // non-numeric timestamp
    expect(parseCookieValue('hello.abc')).toBeNull();
    // negative timestamp
    expect(parseCookieValue('-1.abc')).toBeNull();
    // zero timestamp
    expect(parseCookieValue('0.abc')).toBeNull();
    // non-hex signature
    expect(parseCookieValue('1700000000000.zzzz')).toBeNull();
  });
});

describe('verifyCookieValue (the full path middleware/routes use)', () => {
  const secret = 'admin-secret';
  const now = 1_700_000_000_000;

  it('accepts a fresh, correctly-signed cookie', () => {
    const value = buildCookieValue(now - 60_000, secret);
    expect(verifyCookieValue(value, secret, now)).toBe(true);
  });

  it('rejects an empty cookie', () => {
    expect(verifyCookieValue('', secret, now)).toBe(false);
    expect(verifyCookieValue(undefined, secret, now)).toBe(false);
  });

  it('rejects when the signature was made with a different secret', () => {
    const value = buildCookieValue(now - 60_000, 'wrong-secret');
    expect(verifyCookieValue(value, secret, now)).toBe(false);
  });

  it('rejects after 24h', () => {
    const value = buildCookieValue(now - COOKIE_MAX_AGE_MS - 1, secret);
    expect(verifyCookieValue(value, secret, now)).toBe(false);
  });

  it('rejects future-issued timestamps', () => {
    // A clock-skewed cookie from a slow client mustn't outlive the
    // 24h window into the future either.
    const value = buildCookieValue(now + 60_000, secret);
    expect(verifyCookieValue(value, secret, now)).toBe(false);
  });

  it('rejects malformed cookie payloads', () => {
    expect(verifyCookieValue('garbage', secret, now)).toBe(false);
    expect(verifyCookieValue('1234.not-hex', secret, now)).toBe(false);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Brute-force state machine                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

describe('brute-force guard', () => {
  // Lazily import the failure-record function so this `describe` can
  // own its own time mocking without leaking into other suites.
  it('starts with no history for a fresh IP', () => {
    expect(getBruteForceRecord('1.2.3.4')).toBeUndefined();
  });

  it('records up to N failures without tripping cooldown', async () => {
    const { recordBruteForceFailure } = await import('../admin-token');
    for (let i = 0; i < 4; i++) {
      const rec = recordBruteForceFailure('1.2.3.4');
      expect(rec.lockedUntil).toBeUndefined();
      expect(rec.failures).toBe(i + 1);
    }
  });

  it('trips cooldown on the 5th failure inside the window', async () => {
    const { recordBruteForceFailure, checkBruteForce } = await import(
      '../admin-token'
    );
    for (let i = 0; i < 4; i++) {
      recordBruteForceFailure('1.2.3.4');
    }
    const fifth = recordBruteForceFailure('1.2.3.4');
    expect(fifth.lockedUntil).toBeGreaterThan(Date.now());

    // Next checkBruteForce call must throw AdminCooldownError.
    expect(() => checkBruteForce('1.2.3.4')).toThrow(AdminCooldownError);
  });

  it('clearBruteForce resets the bucket', async () => {
    const { recordBruteForceFailure, checkBruteForce } = await import(
      '../admin-token'
    );
    for (let i = 0; i < 4; i++) {
      recordBruteForceFailure('1.2.3.4');
    }
    clearBruteForce('1.2.3.4');
    expect(() => checkBruteForce('1.2.3.4')).not.toThrow();
  });

  it('different IPs are tracked independently', async () => {
    const { recordBruteForceFailure } = await import('../admin-token');
    for (let i = 0; i < 4; i++) {
      recordBruteForceFailure('1.1.1.1');
    }
    // 1.1.1.1 has 4 failures, 2.2.2.2 has none — neither is locked.
    expect(getBruteForceRecord('2.2.2.2')).toBeUndefined();
    expect(getBruteForceRecord('1.1.1.1')?.lockedUntil).toBeUndefined();
  });

  it('after cooldown has elapsed the bucket auto-resets on next check', async () => {
    // Use the real brute-force map (don't reach for a different
    // backing store) — the only thing we depend on is the constant
    // `BRUTE_FORCE_COOLDOWN_MS` and the relative-time semantics.
    const { recordBruteForceFailure, checkBruteForce } = await import(
      '../admin-token'
    );
    // Pre-seed a `lockedUntil` in the past via the public API: bounce
    // the IP past 5 failures and then mock Date.now ahead by ~16 minutes.
    for (let i = 0; i < 5; i++) recordBruteForceFailure('9.9.9.9');
    expect(() => checkBruteForce('9.9.9.9')).toThrow(AdminCooldownError);

    const future = Date.now() + 16 * 60 * 1000;
    const spy = vi.spyOn(Date, 'now').mockReturnValue(future);
    try {
      expect(() => checkBruteForce('9.9.9.9')).not.toThrow();
      expect(getBruteForceRecord('9.9.9.9')).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  IP extraction                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getIpFromHeaders', () => {
  function headersFrom(record: Record<string, string>): Headers {
    const h = new Headers();
    for (const [k, v] of Object.entries(record)) h.set(k, v);
    return h;
  }

  it('uses the leftmost x-forwarded-for token', () => {
    const h = headersFrom({
      'x-forwarded-for': '1.1.1.1, 2.2.2.2, 3.3.3.3',
    });
    expect(getIpFromHeaders(h)).toBe('1.1.1.1');
  });

  it('trims whitespace around x-forwarded-for tokens', () => {
    const h = headersFrom({ 'x-forwarded-for': '   1.1.1.1   ,   2.2.2.2' });
    expect(getIpFromHeaders(h)).toBe('1.1.1.1');
  });

  it('falls back to x-real-ip when x-forwarded-for is absent', () => {
    const h = headersFrom({ 'x-real-ip': '4.4.4.4' });
    expect(getIpFromHeaders(h)).toBe('4.4.4.4');
  });

  it('returns "unknown" when neither header is set', () => {
    expect(getIpFromHeaders(headersFrom({}))).toBe('unknown');
  });

  it('prefers x-forwarded-for over x-real-ip', () => {
    const h = headersFrom({
      'x-forwarded-for': '5.5.5.5',
      'x-real-ip': '6.6.6.6',
    });
    expect(getIpFromHeaders(h)).toBe('5.5.5.5');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Cookie name re-export sanity                                              */
/* ────────────────────────────────────────────────────────────────────────── */

describe('public constants', () => {
  it('ADMIN_COOKIE_NAME matches the spec', () => {
    expect(ADMIN_COOKIE_NAME).toBe('gh-curio-admin');
  });

  it('COOKIE_MAX_AGE_MS equals 24 hours', () => {
    expect(COOKIE_MAX_AGE_MS).toBe(24 * 60 * 60 * 1000);
  });
});
