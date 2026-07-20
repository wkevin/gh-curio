import { describe, it, expect } from 'vitest';
import { mergeEffectiveConfig } from '../load-effective-config';
import { DEFAULT_CONFIG, type AppConfig } from '../config';

/**
 * IF-18-01 — pure merge tests (no fs). Confirms per-key uiVisibility merge,
 * wholesale scalar override, malformed-override tolerance, and that foreign
 * UserConfig keys (locale / themePreset) are ignored.
 */
const base: AppConfig = {
  ...DEFAULT_CONFIG,
  uiVisibility: { ...DEFAULT_CONFIG.uiVisibility, canDeleteRepo: false, canAddRepo: true },
};

describe('mergeEffectiveConfig', () => {
  it('returns base unchanged for null / non-object override', () => {
    expect(mergeEffectiveConfig(base, null)).toEqual(base);
    expect(mergeEffectiveConfig(base, 'nope')).toEqual(base);
    expect(mergeEffectiveConfig(base, 42)).toEqual(base);
  });

  it('merges uiVisibility PER FIELD (untouched keys keep base)', () => {
    const merged = mergeEffectiveConfig(base, { uiVisibility: { canDeleteRepo: true } });
    expect(merged.uiVisibility.canDeleteRepo).toBe(true); // overridden
    expect(merged.uiVisibility.canAddRepo).toBe(true); // untouched → base
    // base object not mutated
    expect(base.uiVisibility.canDeleteRepo).toBe(false);
  });

  it('ignores non-boolean uiVisibility values', () => {
    const merged = mergeEffectiveConfig(base, {
      uiVisibility: { canDeleteRepo: 'yes', canAddRepo: false },
    });
    expect(merged.uiVisibility.canDeleteRepo).toBe(false); // string ignored → base
    expect(merged.uiVisibility.canAddRepo).toBe(false); // valid boolean applied
  });

  it('overrides theme only for the three legal values', () => {
    expect(mergeEffectiveConfig(base, { theme: 'dark' }).theme).toBe('dark');
    expect(mergeEffectiveConfig(base, { theme: 'neon' }).theme).toBe(base.theme);
  });

  it('overrides defaultSort per field', () => {
    const merged = mergeEffectiveConfig(base, { defaultSort: { by: 'stars' } });
    expect(merged.defaultSort.by).toBe('stars');
    expect(merged.defaultSort.order).toBe(base.defaultSort.order);
  });

  it('accepts columnsVisible only when every entry is a known column', () => {
    expect(mergeEffectiveConfig(base, { columnsVisible: ['stars', 'shape'] }).columnsVisible).toEqual([
      'stars',
      'shape',
    ]);
    // one bogus entry → whole field ignored (no silent truncation)
    expect(
      mergeEffectiveConfig(base, { columnsVisible: ['stars', 'bogus'] }).columnsVisible,
    ).toEqual(base.columnsVisible);
  });

  it('ignores foreign UserConfig keys (locale / themePreset)', () => {
    const merged = mergeEffectiveConfig(base, {
      locale: 'en',
      themePreset: 'ocean',
      uiVisibility: { canDeleteRepo: true },
    });
    expect(merged.uiVisibility.canDeleteRepo).toBe(true);
    expect(merged).not.toHaveProperty('locale');
    expect(merged).not.toHaveProperty('themePreset');
  });
});
