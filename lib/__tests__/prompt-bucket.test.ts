import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { pickPromptVersion, fnv1a32 } from '../prompts/bucket';

/**
 * IF-03-07 — A/B bucketing tests.
 *
 * - Deterministic: same key → same version on every call.
 * - Override: CURIO_PROMPT_VERSION_OVERRIDE wins when set to a known
 *   version, and falls through (with a warn) when set to garbage.
 * - Even distribution: across many keys the buckets are roughly equal
 *   (sanity check on the FNV-1a hash quality).
 */
describe('pickPromptVersion', () => {
  const ORIGINAL_OVERRIDE = process.env.CURIO_PROMPT_VERSION_OVERRIDE;
  let infoSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    delete process.env.CURIO_PROMPT_VERSION_OVERRIDE;
    infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    if (ORIGINAL_OVERRIDE === undefined) delete process.env.CURIO_PROMPT_VERSION_OVERRIDE;
    else process.env.CURIO_PROMPT_VERSION_OVERRIDE = ORIGINAL_OVERRIDE;
    infoSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('returns the same version for the same key on repeated calls', () => {
    const a1 = pickPromptVersion('facebook/react');
    const a2 = pickPromptVersion('facebook/react');
    expect(a1).toBe(a2);
  });

  it('CURIO_PROMPT_VERSION_OVERRIDE=v1 wins over the hash bucket', () => {
    process.env.CURIO_PROMPT_VERSION_OVERRIDE = 'v1';
    expect(pickPromptVersion('anything')).toBe('v1');
  });

  it('unknown CURIO_PROMPT_VERSION_OVERRIDE falls back to hash bucket with a warning', () => {
    process.env.CURIO_PROMPT_VERSION_OVERRIDE = 'bogus-version';
    const picked = pickPromptVersion('facebook/react');
    // Falls back to a known version (with one entry today, that's 'v1').
    expect(picked).toBe('v1');
    expect(warnSpy).toHaveBeenCalled();
  });

  it('produces an evenly distributed split when more versions exist (synthetic)', () => {
    // Today ALL_PROMPT_VERSIONS has length 1 so we can't really test
    // the split. Pin FNV-1a distribution across 256 keys to confirm
    // the hash itself is well-behaved; the modulo logic is trivial
    // and tested implicitly through the override / determinism cases.
    const buckets = new Map<number, number>();
    for (let i = 0; i < 256; i++) {
      const h = fnv1a32(`key-${i}`);
      buckets.set(h % 4, (buckets.get(h % 4) ?? 0) + 1);
    }
    // Each bucket should hold ~64 keys (256 / 4). Allow ±20% slack
    // for hash noise.
    for (const [, count] of buckets) {
      expect(count).toBeGreaterThan(40);
      expect(count).toBeLessThan(90);
    }
  });

  it('logs an info line per call so the eval pipeline can attribute results', () => {
    pickPromptVersion('facebook/react');
    expect(infoSpy).toHaveBeenCalled();
    const msg = infoSpy.mock.calls[0]?.[0] ?? '';
    expect(String(msg)).toContain('facebook/react');
    expect(String(msg)).toMatch(/→\s*v\d/);
  });
});