/**
 * The home's italic words (title accent, its outlined echoes, the contact title's italic word, the
 * giant "écris-moi." / "write to me.") use a subset of Playfair Display italic, weight 500,
 * holding only the glyphs below, instead of the 38.9 KB Google "latin" italic file.
 *
 * Single source of truth:
 *   - HomeScroll.astro builds the @font-face (with this exact unicode-range) and the preload from
 *     it, and warns at build time if one of its italic words needs a glyph missing here;
 *   - scripts/subset-accent-font.mjs reads ACCENT_GLYPHS from this file to regenerate the font.
 *
 * Changing one of those words: add its new characters to ACCENT_GLYPHS, then run
 *   npm i --no-save subset-font@2 && node scripts/subset-accent-font.mjs
 * (the tool is not a project dependency). A glyph missing from the subset is not an error for the
 * reader: the browser falls back to the full Playfair italic for that character only.
 */
export const ACCENT_GLYPHS = ' -.AIacdegijmnoprstuwé';
export const ACCENT_FONT_URL = '/assets/fonts/playfair-italic-500-accent.woff2';
export const ACCENT_FAMILY = 'Playfair Display Accent';

/** CSS unicode-range for the glyphs above, e.g. "U+20, U+2D, …". */
export const accentUnicodeRange = () =>
  [...new Set(ACCENT_GLYPHS)]
    .map((ch) => ch.codePointAt(0)!)
    .sort((a, b) => a - b)
    .map((cp) => `U+${cp.toString(16).toUpperCase()}`)
    .join(', ');

/** Characters of `text` that the subset does not cover. */
export const missingAccentGlyphs = (text: string) => [...new Set(text)].filter((ch) => !ACCENT_GLYPHS.includes(ch));
