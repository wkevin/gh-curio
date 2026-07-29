import { describe, it, expect } from 'vitest';
import {
  THEME_PRESETS,
  PRESET_PALETTES,
  presetLabelKey,
  paletteToCss,
  type ThemePreset,
} from '../theme-presets';

/**
 * UC-07-05 — theme preset coverage.
 *
 * These tests guard the schema ↔ palette ↔ CSS-output pipeline so a
 * future contributor adding a preset can't accidentally:
 *   - typo a preset id (so the dropdown silently no-ops)
 *   - drop a field from a palette (so the chip colors fall back to defaults
 *     silently for one tag dimension)
 *   - forget to update the CSS emitter (so the preset ships in JS but
 *     never reaches the DOM)
 */

describe('THEME_PRESETS', () => {
  it('contains the documented v0.3 preset ids', () => {
    expect(THEME_PRESETS).toEqual([
      'default',
      'ocean',
      'forest',
      'sunset',
      'lavender',
    ]);
  });

  it('every preset id has a matching palette entry', () => {
    for (const id of THEME_PRESETS) {
      expect(PRESET_PALETTES[id]).toBeDefined();
    }
  });

  it('every palette has all 6 HSL triples', () => {
    for (const id of THEME_PRESETS) {
      const palette = PRESET_PALETTES[id];
      expect(typeof palette.shape).toBe('string');
      expect(typeof palette.modality).toBe('string');
      expect(typeof palette.task).toBe('string');
      expect(typeof palette.domain).toBe('string');
      expect(typeof palette.industry).toBe('string');
      expect(typeof palette.accent).toBe('string');
      // HSL triple format: "<hue> <sat>% <light>%" where each number may
      // have a decimal part (e.g. `4.8%`). We don't pin to a precision
      // — that would reject perfectly valid CSS like `217.5 91% 60%`.
      const tripleRe = /^\d+(\.\d+)? \d+(\.\d+)?% \d+(\.\d+)?%$/;
      expect(palette.shape).toMatch(tripleRe);
      expect(palette.modality).toMatch(tripleRe);
      expect(palette.task).toMatch(tripleRe);
      expect(palette.domain).toMatch(tripleRe);
      expect(palette.industry).toMatch(tripleRe);
      expect(palette.accent).toMatch(tripleRe);
    }
  });
});

describe('presetLabelKey()', () => {
  it('returns the i18n key for a given preset id', () => {
    expect(presetLabelKey('ocean')).toBe('theme.preset.ocean');
    expect(presetLabelKey('forest')).toBe('theme.preset.forest');
  });

  it('covers every preset id', () => {
    for (const id of THEME_PRESETS) {
      expect(presetLabelKey(id as ThemePreset)).toBe(`theme.preset.${id}`);
    }
  });
});

describe('paletteToCss()', () => {
  it('emits a :root[data-theme-preset] block with all 6 variables', () => {
    const css = paletteToCss(PRESET_PALETTES.ocean);
    expect(css).toMatch(/^:root\[data-theme-preset\] \{/);
    expect(css).toContain('--tag-shape:');
    expect(css).toContain('--tag-modality:');
    expect(css).toContain('--tag-task:');
    expect(css).toContain('--tag-domain:');
    expect(css).toContain('--tag-industry:');
    expect(css).toContain('--accent:');
    expect(css.trim().endsWith('}')).toBe(true);
  });

  it('emits the exact HSL triple for the palette fields', () => {
    const palette = PRESET_PALETTES.sunset;
    const css = paletteToCss(palette);
    expect(css).toContain(palette.shape);
    expect(css).toContain(palette.modality);
    expect(css).toContain(palette.task);
    expect(css).toContain(palette.domain);
    expect(css).toContain(palette.industry);
    expect(css).toContain(palette.accent);
  });
});