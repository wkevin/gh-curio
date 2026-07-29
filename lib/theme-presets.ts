/**
 * UC-07-05 — custom theme presets.
 *
 * A preset is a named palette override for the 4 tag dimension colors +
 * the accent color. Each preset is a tuple of HSL triples (matching the
 * CSS-variable format in `app/globals.css`: `<hue> <saturation>% <lightness>%`).
 *
 * Why presets instead of a free-form HSL picker?
 *   - palette coherence is hard: a single accent hue that looks good with
 *     blue might clash with the existing shape=blue tag. The presets are
 *     hand-tuned so all 4 tag hues + the accent coexist cleanly.
 *   - presets are shareable / bookmarkable (you can mention "I'm on Sunset
 *     and the chip reads X" and others can match it).
 *   - the v0.3 scope ([P3]) doesn't justify a HSL-derivation library;
 *     presets are 4 lines of code each and need no math.
 *
 * The neutral palette (background / foreground / muted / border) stays in
 * `app/globals.css` and is unaffected by presets — those are the
 * "chrome" colors that should remain readable regardless of accent.
 *
 * Adding a preset: add a literal to `THEME_PRESETS`, add the matching
 * type entry, then add a dropdown option in `components/theme-preset-picker.tsx`
 * and an i18n label in `lib/i18n/dictionaries.ts`. No other file needs to
 * change — `app/layout.tsx` reads from this module at render time.
 */

export const THEME_PRESETS = [
  'default',
  'ocean',
  'forest',
  'sunset',
  'lavender',
] as const;

export type ThemePreset = (typeof THEME_PRESETS)[number];

/**
 * Color overrides per preset. Values are HSL triples (no `hsl()` wrapper)
 * so they can be dropped straight into a CSS-variable declaration.
 *
 * Each preset picks 4 distinct hues for the tag dimensions that all sit
 * at similar saturation + lightness so the chips feel like one family.
 * The `accent` field is a slightly desaturated tint used for hover / focus
 * highlights on neutral surfaces.
 */
export interface PresetPalette {
  /** shape hue (e.g. blue, teal) — HSL triple "H S% L%" */
  shape: string;
  /** modality hue (e.g. purple, magenta) */
  modality: string;
  /** task hue (e.g. green, lime) */
  task: string;
  /** domain hue (e.g. orange, amber) */
  domain: string;
  /** industry hue (UC-14-06 — 5th tag dimension). Sits between purple and
   *  orange on the wheel by default so it's visually distinct from the
   *  other 4 in every preset. */
  industry: string;
  /** neutral accent for hover/focus tints */
  accent: string;
}

export const PRESET_PALETTES: Record<ThemePreset, PresetPalette> = {
  default: {
    // Mirrors the existing values in app/globals.css :root for users who
    // never set a preset. Keeping them here makes "default" first-class
    // instead of a special-cased "no override" path.
    shape: '217 91% 60%',
    modality: '271 81% 56%',
    task: '142 71% 45%',
    domain: '25 95% 53%',
    industry: '330 75% 55%',     // rose — between purple and orange on the wheel
    accent: '240 4.8% 95.9%',
  },
  ocean: {
    // Cool palette: blues + teals. Modality slides into indigo so the
    // purple/blue split still reads. Industry stays warm (pink) to anchor
    // the otherwise all-cool set.
    shape: '199 89% 48%',       // sky blue
    modality: '231 76% 56%',    // indigo
    task: '174 72% 41%',        // teal
    domain: '47 95% 53%',       // golden yellow (the "sun on water" accent)
    industry: '340 65% 60%',     // warm pink — cool-palette anchor
    accent: '210 20% 96%',
  },
  forest: {
    // Earthy greens + warm browns. Task and domain stay distinct via
    // hue distance (~95° apart on the wheel). Industry shifts to a
    // desaturated mauve so the earth palette keeps its quiet mood.
    shape: '122 39% 49%',       // sage green
    modality: '88 50% 42%',     // olive
    task: '46 65% 47%',         // mustard
    domain: '18 70% 50%',       // terracotta
    industry: '320 30% 50%',     // mauve — earthy purple
    accent: '90 15% 95%',
  },
  sunset: {
    // Warm palette: orange / pink / amber. Task shifts to a deep red so
    // it doesn't blend with domain's orange. Industry goes cool (purple)
    // to balance the otherwise all-warm set.
    shape: '14 90% 58%',        // coral
    modality: '330 81% 60%',    // hot pink
    task: '355 78% 52%',        // crimson
    domain: '45 95% 55%',       // amber
    industry: '260 50% 60%',    // cool purple — warm-palette anchor
    accent: '20 30% 96%',
  },
  lavender: {
    // Soft purples + blues. Lightness bumped a touch so the palette feels
    // pastel rather than jewel-tone. Industry goes teal-green so the cool
    // pastel set has a nature-accent chip.
    shape: '262 70% 68%',       // lavender
    modality: '291 55% 62%',    // mauve
    task: '199 65% 60%',        // periwinkle
    domain: '328 70% 70%',      // rose
    industry: '175 50% 50%',    // teal — cool-pastel nature accent
    accent: '270 25% 96%',
  },
};

/**
 * Resolve the user-facing display name key for a preset. The UI maps
 * these through the i18n dictionary (`theme.preset.<id>`).
 */
export function presetLabelKey(preset: ThemePreset): string {
  return `theme.preset.${preset}`;
}

/**
 * Render the palette as a `<style>` body suitable for injection into the
 * `<head>` (server-side, no JS required). Returns a `string` (not JSX)
 * so callers can splice it directly into a `<style>` tag.
 *
 * Only the HSL components are emitted; the :root variable names live
 * in `app/globals.css`. This indirection lets the user override the
 * palette without re-declaring the whole design token surface.
 *
 * Note: dark mode (.dark) overrides are NOT included — the `*-fg`
 * (text) colors are recomputed by `app/globals.css` for dark mode based
 * on the same hue. If you change a preset's `shape` to a darker hue,
 * the dark-mode fg will still work; if you change saturation so much
 * that the contrast flips, you'd need to also override the .dark block
 * here (not implemented in v0.3 — see notes on tag color WCAG checks).
 */
export function paletteToCss(palette: PresetPalette): string {
  return `:root[data-theme-preset] {
  --tag-shape: ${palette.shape};
  --tag-modality: ${palette.modality};
  --tag-task: ${palette.task};
  --tag-domain: ${palette.domain};
  --tag-industry: ${palette.industry};
  --accent: ${palette.accent};
}`;
}