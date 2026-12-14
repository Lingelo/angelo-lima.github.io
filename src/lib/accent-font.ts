/**
 * The site's gold italic words (the home title accent and its echoes, the contact title's italic
 * word, the home's giant "écris-moi." / "write to me.", the page bands' accents and tag names)
 * use a subset of Playfair Display italic, weight 500, holding only the glyphs below, instead of
 * the 38.9 KB Google "latin" italic file.
 *
 * Single source of truth:
 *   - AccentFont.astro emits the @font-face (with this exact unicode-range) and the preload;
 *   - warnMissingAccent() is called at build time wherever such a word is rendered;
 *   - scripts/subset-accent-font.mjs reads ACCENT_GLYPHS from this file to regenerate the font.
 * The CSS refers to the family by name: --hs-italic (home-scroll.css), --font-accent (dark-theme.css).
 *
 * Glyphs = union of: augmenté, AI-Augmented, mission, project, écris-moi., write to me., moi, me,
 * Tags, non trouvée, and every FR/EN tag name at the time of writing.
 * A new word or tag with another character: add it here, then run
 *   npm i --no-save subset-font@2 && node scripts/subset-accent-font.mjs
 * (the tool is not a project dependency). A missing glyph is not an error for the reader: the
 * browser falls back to the full Playfair italic for that character, at the cost of 38.9 KB.
 */
export const ACCENT_GLYPHS = ' -.018ACDIOPSTWabcdeghijlmnoprstuvwyé';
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

const warned = new Set<string>();
/** Build-time warning (once per word) when an italic accent needs a glyph outside the subset. */
export function warnMissingAccent(text: string, where: string) {
  const missing = missingAccentGlyphs(text);
  if (!missing.length || warned.has(text)) return;
  warned.add(text);
  console.warn(
    `[accent-font] ${where}: "${text}" needs glyphs missing from the subset: ${JSON.stringify(missing.join(''))}. ` +
      'Add them to ACCENT_GLYPHS (src/lib/accent-font.ts) and run scripts/subset-accent-font.mjs.',
  );
}
